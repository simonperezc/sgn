import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  atiendeEseDia,
  conProfesional,
  horarioDelDia,
  nombreSiHayVarios,
  profesionalesDelServicio,
  serviciosOfrecidos,
} from '../../agenda/agenda-profesionales';
import { bloqueosEntre, sinBloqueos } from '../../agenda/bloqueos';
import { ahoraEnUruguay } from '../../agenda/disponibilidad';
import { turnosQueOcupan } from '../../agenda/vigencia';
import { normalizarTelefono } from '../../clientes/telefono';
import { Cliente } from '../../entities/cliente.entity';
import { ConversacionBot } from '../../entities/conversacion-bot.entity';
import {
  Canal,
  EstadoTurno,
  MetodoPago,
  TipoNotificacion,
} from '../../entities/enums';
import { Negocio } from '../../entities/negocio.entity';
import { Profesional } from '../../entities/profesional.entity';
import { Servicio } from '../../entities/servicio.entity';
import { Turno } from '../../entities/turno.entity';
import { Notificacion } from '../../entities/notificacion.entity';
import {
  MERCADO_PAGO,
  type MercadoPagoCliente,
} from '../../pagos/mercado-pago.cliente';
import { PagosService, type ResultadoPago } from '../../pagos/pagos.service';
import {
  HORIZONTE_DIAS,
  RETENCION_MIN,
  ReservaPublicaService,
  sumarDias,
} from '../../reservas/reserva-publica.service';
import {
  CANAL_MENSAJERIA,
  type Boton,
  type CanalMensajeria,
  type MensajeEntrante,
  type MensajeSaliente,
} from '../canal-mensajeria';
import {
  cancelacionPermitida,
  fechaCorta,
  fechaLarga,
  HORAS_LIMITE_CANCELACION,
  minutosHasta,
} from './bot-formato';

/** Una conversación sin actividad durante este tiempo vuelve a empezar. */
export const VENCIMIENTO_MIN = 30;
const FECHAS_POR_PAGINA = 6;
const HORARIOS_POR_FILA = 4;
const MAX_NOMBRE = 100;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Parámetro del enlace para vincular el chat desde la reserva web (RF-99). */
export const PREFIJO_VINCULAR = 'vin_';

type Paso =
  | 'INICIO'
  | 'SERVICIO'
  | 'PROFESIONAL'
  | 'FECHA'
  | 'HORARIO'
  | 'CONSENTIMIENTO'
  | 'NOMBRE'
  | 'CONTACTO'
  | 'PAGO'
  | 'CONFIRMACION'
  | 'CANCELAR_CONTACTO'
  | 'CANCELAR_ELEGIR'
  | 'CANCELAR_CONFIRMAR'
  | 'VINCULAR';

type Respuesta = MensajeSaliente[];

const TEXTO = {
  sinNegocio:
    'Hola. Para reservar un turno, abrí el enlace de Telegram que te compartió el negocio.',
  negocioInexistente:
    'No encontramos ese negocio. Pedile al negocio que te comparta su enlace de nuevo.',
  noEntendi:
    'No entendí tu mensaje. Usá los botones o escribí /reservar para pedir un turno o /cancelar para cancelar uno.',
  noVigente: 'Esa opción ya no está disponible.',
  profesionalNoDisponible: 'El profesional que elegiste ya no está disponible.',
  cualquiera: 'Cualquiera',
  yaCancelado: 'Ese turno ya está cancelado.',
  vencida: 'La conversación anterior venció. Empecemos de nuevo.',
  error:
    'Tuvimos un problema y no pudimos completar tu pedido. Probá de nuevo en unos minutos.',
  compartirTelefono: 'Compartir mi teléfono',
  contactoAjeno:
    'Ese contacto no es el tuyo. Para seguir, tocá «Compartir mi teléfono» y enviá tu propio número.',
  necesitoTelefono:
    'Para seguir necesitamos tu teléfono. Tocá el botón «Compartir mi teléfono» que aparece debajo.',
  telefonoInvalido:
    'Solo podemos reservar con un teléfono de Uruguay. Si tenés otro número, comunicate con el negocio.',
};

/**
 * Bot de reservas (CU 9): conversación por pasos, independiente del canal
 * (RNF-27). Reserva con las mismas reglas y la misma transacción que el
 * formulario web, y cancela respetando el límite de 23 horas (RF-35).
 */
@Injectable()
export class BotService implements OnModuleInit {
  private readonly logger = new Logger(BotService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(CANAL_MENSAJERIA) private readonly canal: CanalMensajeria,
    private readonly reservas: ReservaPublicaService,
    private readonly pagos: PagosService,
    @Inject(MERCADO_PAGO) private readonly mp: MercadoPagoCliente,
  ) {}

  onModuleInit(): void {
    // CP-S5-39 y 40: el bot avisa el resultado del pago en línea.
    this.pagos.alResolverPago((resultado) => this.avisarPago(resultado));
  }

  /** Procesa un mensaje del cliente y le responde por el mismo canal. */
  async procesar(mensaje: MensajeEntrante): Promise<void> {
    if (mensaje.boton) {
      await this.canal.confirmarBoton(mensaje.boton.id).catch(() => undefined);
    }
    const conversacion = await this.tomar(mensaje);
    if (!conversacion) {
      return; // Notificación repetida: ya se procesó (CP-S5-46).
    }
    let respuestas: Respuesta;
    try {
      respuestas = await this.responder(conversacion, mensaje);
    } catch (error) {
      this.logger.error(`Error en la conversación del bot: ${String(error)}`);
      this.reiniciar(conversacion);
      respuestas = [{ texto: TEXTO.error }];
    }
    // Registra esta actividad para el vencimiento de 30 minutos. Hay que
    // asignarla explícitamente: TypeORM guarda el valor que tiene la entidad
    // (el leído al empezar) en lugar de la hora actual.
    conversacion.actualizadaEn = new Date();
    await this.dataSource.getRepository(ConversacionBot).save(conversacion);
    for (const respuesta of respuestas) {
      await this.enviar(mensaje.chatId, respuesta);
    }
  }

  /** Envía un mensaje; si el canal falla, lo registra sin detalles técnicos (CP-S5-47). */
  async enviar(chatId: string, mensaje: MensajeSaliente): Promise<boolean> {
    try {
      await this.canal.enviar(chatId, mensaje);
      return true;
    } catch (error) {
      this.logger.error(
        `No se pudo enviar un mensaje por ${this.canal.nombre}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  /**
   * Toma la conversación del chat y marca la notificación como procesada,
   * con la fila bloqueada: si la misma notificación llega dos veces, aunque
   * sea al mismo tiempo, la segunda se descarta (CP-S5-46).
   */
  private async tomar(
    mensaje: MensajeEntrante,
  ): Promise<ConversacionBot | null> {
    return this.dataSource.transaction(async (em) => {
      await em
        .createQueryBuilder()
        .insert()
        .into(ConversacionBot)
        .values({ canal: this.canal.nombre, chatId: mensaje.chatId })
        .orIgnore()
        .execute();
      const conversacion = await em.findOneOrFail(ConversacionBot, {
        where: { canal: this.canal.nombre, chatId: mensaje.chatId },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        conversacion.ultimaActualizacion !== null &&
        BigInt(conversacion.ultimaActualizacion) >=
          BigInt(mensaje.idActualizacion)
      ) {
        return null;
      }
      conversacion.ultimaActualizacion = String(mensaje.idActualizacion);
      await em.update(
        ConversacionBot,
        { canal: conversacion.canal, chatId: conversacion.chatId },
        { ultimaActualizacion: conversacion.ultimaActualizacion },
      );
      return conversacion;
    });
  }

  private async responder(
    c: ConversacionBot,
    m: MensajeEntrante,
  ): Promise<Respuesta> {
    const texto = m.texto?.trim() ?? '';
    const [primera, parametro] = texto.split(/\s+/);
    const comando = primera?.startsWith('/')
      ? primera.split('@')[0].toLowerCase()
      : null;
    const dato = m.boton?.dato;

    if (comando === '/start') {
      return this.iniciar(c, parametro);
    }
    if (dato?.startsWith('rc:')) {
      // Botón del recordatorio de 24 horas (CU 10, paso 3).
      return this.cancelarDesdeRecordatorio(c, dato.slice(3));
    }
    const negocio = c.negocioId
      ? await this.dataSource
          .getRepository(Negocio)
          .findOneBy({ id: c.negocioId, activo: true })
      : null;
    if (!negocio) {
      this.reiniciar(c, null);
      return [{ texto: TEXTO.sinNegocio }];
    }
    const vencida =
      c.paso !== 'INICIO' &&
      Date.now() - c.actualizadaEn.getTime() > VENCIMIENTO_MIN * 60_000;
    if (vencida) {
      this.reiniciar(c);
      return [{ texto: TEXTO.vencida }, this.menu(negocio)];
    }
    if (comando === '/reservar' || dato === 'menu:reservar') {
      return this.empezarReserva(c, negocio);
    }
    if (comando === '/cancelar' || dato === 'menu:cancelar') {
      return this.empezarCancelacion(c, negocio);
    }
    if (comando === '/ayuda' || comando === '/menu') {
      this.reiniciar(c);
      return [this.menu(negocio)];
    }

    const paso = c.paso as Paso;
    const respuesta = await this.segunPaso(c, negocio, paso, m, dato, comando);
    if (respuesta) {
      return respuesta;
    }
    // CP-S5-36 y CP-S5-30: algo que no corresponde al paso actual.
    const aviso =
      dato !== undefined
        ? TEXTO.noVigente
        : paso === 'CONTACTO' ||
            paso === 'CANCELAR_CONTACTO' ||
            paso === 'VINCULAR'
          ? TEXTO.necesitoTelefono
          : TEXTO.noEntendi;
    return [{ texto: aviso }, ...(await this.preguntar(c, negocio))];
  }

  /** Atiende la entrada esperada en cada paso; null si no corresponde. */
  private async segunPaso(
    c: ConversacionBot,
    negocio: Negocio,
    paso: Paso,
    m: MensajeEntrante,
    dato: string | undefined,
    comando: string | null,
  ): Promise<Respuesta | null> {
    const [clave, valor] = dato ? partir(dato) : [undefined, undefined];
    if (
      (paso === 'FECHA' || paso === 'HORARIO') &&
      !(await this.elegidoDisponible(c, negocio))
    ) {
      return this.elegirOtroProfesional(c, negocio);
    }
    switch (paso) {
      case 'SERVICIO':
        return clave === 'srv' ? this.elegirServicio(c, negocio, valor) : null;
      case 'PROFESIONAL':
        return clave === 'prof'
          ? this.elegirProfesional(c, negocio, valor)
          : null;
      case 'FECHA':
        if (clave === 'f') return this.elegirFecha(c, negocio, valor);
        if (clave === 'fmas' && FECHA.test(valor)) {
          c.datos = { ...c.datos, desde: valor };
          return this.listaFechas(c, negocio);
        }
        return null;
      case 'HORARIO':
        if (clave === 'h') return this.elegirHorario(c, negocio, valor);
        if (clave === 'volver') {
          c.paso = 'FECHA';
          return this.listaFechas(c, negocio);
        }
        return null;
      case 'CONSENTIMIENTO':
        if (dato === 'cons:si') {
          c.paso = 'NOMBRE';
          return [this.pedirNombre()];
        }
        if (dato === 'cons:no') {
          // RF-79: rechazar corta la reserva sin guardar ningún dato (CP-S5-29).
          this.reiniciar(c);
          return [
            {
              texto:
                'Entendido. Sin tu consentimiento no podemos tomar la reserva, así que no guardamos ningún dato. Si cambiás de idea, escribí /reservar.',
            },
          ];
        }
        return null;
      case 'NOMBRE':
        return m.texto !== undefined && !comando && !dato
          ? this.recibirNombre(c, m.texto)
          : null;
      case 'CONTACTO':
        return m.contacto ? this.recibirContacto(c, negocio, m) : null;
      case 'PAGO':
        if (dato === 'pago:MP' || dato === 'pago:EF') {
          c.datos = {
            ...c.datos,
            metodoPago:
              dato === 'pago:MP'
                ? MetodoPago.MERCADO_PAGO
                : MetodoPago.EFECTIVO,
          };
          c.paso = 'CONFIRMACION';
          return [await this.resumen(c, negocio)];
        }
        return null;
      case 'CONFIRMACION':
        if (dato === 'conf:si') return this.confirmarReserva(c, negocio);
        if (dato === 'conf:no') {
          this.reiniciar(c);
          return [
            {
              texto:
                'Listo, no hicimos la reserva y no guardamos tus datos. Escribí /reservar cuando quieras.',
            },
          ];
        }
        return null;
      case 'CANCELAR_CONTACTO':
        return m.contacto ? this.identificarParaCancelar(c, negocio, m) : null;
      case 'VINCULAR':
        return m.contacto ? this.vincular(c, negocio, m) : null;
      case 'CANCELAR_ELEGIR':
        if (clave === 'ct') return this.elegirTurnoACancelar(c, negocio, valor);
        if (dato === 'cc:no') return this.noCancelar(c);
        return null;
      case 'CANCELAR_CONFIRMAR':
        if (dato === 'cc:si') return this.cancelarTurno(c, negocio);
        if (dato === 'cc:no') return this.noCancelar(c);
        return null;
      default:
        return null;
    }
  }

  /** Vuelve a mostrar lo que se espera en el paso actual. */
  private async preguntar(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    switch (c.paso as Paso) {
      case 'SERVICIO':
        return this.empezarReserva(c, negocio);
      case 'PROFESIONAL':
        return this.pedirProfesional(c, negocio);
      case 'FECHA':
        return this.listaFechas(c, negocio);
      case 'HORARIO':
        return this.listaHorarios(c, negocio);
      case 'CONSENTIMIENTO':
        return [await this.clausula(negocio)];
      case 'NOMBRE':
        return [this.pedirNombre()];
      case 'CONTACTO':
      case 'CANCELAR_CONTACTO':
        return [this.pedirContacto()];
      case 'VINCULAR':
        return [this.pedirContactoParaVincular(negocio)];
      case 'PAGO':
        return [await this.formasDePago(c, negocio)];
      case 'CONFIRMACION':
        return [await this.resumen(c, negocio)];
      case 'CANCELAR_ELEGIR':
      case 'CANCELAR_CONFIRMAR':
        return this.empezarCancelacion(c, negocio);
      default:
        return [this.menu(negocio)];
    }
  }

  // --- Inicio ---------------------------------------------------------

  /** /start <negocioId>: el enlace del negocio abre la conversación (CU 9, paso 1). */
  private async iniciar(
    c: ConversacionBot,
    parametro: string | undefined,
  ): Promise<Respuesta> {
    // RF-99: "vin_<negocioId>" viene del botón de la reserva web.
    const vincular = parametro?.startsWith(PREFIJO_VINCULAR) ?? false;
    let negocioId = vincular
      ? parametro?.slice(PREFIJO_VINCULAR.length)
      : parametro;
    if (!negocioId) {
      if (!c.negocioId) {
        return [{ texto: TEXTO.sinNegocio }];
      }
      negocioId = c.negocioId;
    }
    const negocio = /^[0-9a-f-]{36}$/i.test(negocioId)
      ? await this.dataSource
          .getRepository(Negocio)
          .findOneBy({ id: negocioId, activo: true })
      : null;
    if (!negocio) {
      this.reiniciar(c, null);
      return [{ texto: TEXTO.negocioInexistente }];
    }
    this.reiniciar(c, negocio.id);
    if (vincular) {
      c.paso = 'VINCULAR';
      return [this.pedirContactoParaVincular(negocio)];
    }
    return [this.menu(negocio, true)];
  }

  private pedirContactoParaVincular(negocio: Negocio): MensajeSaliente {
    return {
      texto: `Hola. Para recibir por acá los recordatorios y avisos de tus turnos en ${negocio.nombre}, tocá «Compartir mi teléfono». Usamos el mismo teléfono con el que reservaste.`,
      pedirContacto: TEXTO.compartirTelefono,
    };
  }

  /**
   * RF-99: vincula el chat con la ficha del cliente que reservó por la web.
   * La respuesta es la misma exista o no la ficha: no revela si el teléfono
   * está registrado en el negocio (RNF-33).
   */
  private async vincular(
    c: ConversacionBot,
    negocio: Negocio,
    m: MensajeEntrante,
  ): Promise<Respuesta> {
    const resultado = this.telefonoDelContacto(m);
    if ('error' in resultado) {
      return [
        { texto: resultado.error, pedirContacto: TEXTO.compartirTelefono },
      ];
    }
    await this.dataSource
      .getRepository(Cliente)
      .update(
        { negocioId: negocio.id, telefono: resultado.telefono },
        { telegramChatId: c.chatId },
      );
    this.reiniciar(c);
    return [
      {
        texto: `Listo. Si tenés turnos en ${negocio.nombre} con ese teléfono, te vamos a avisar por acá: recordatorios 24 y 2 horas antes, y cualquier cambio del negocio.`,
      },
      this.menu(negocio),
    ];
  }

  private menu(negocio: Negocio, saludo = false): MensajeSaliente {
    return {
      texto: saludo
        ? `Hola, soy el asistente de turnos de ${negocio.nombre}. ¿Qué querés hacer?`
        : `¿Qué querés hacer en ${negocio.nombre}?`,
      botones: [
        [{ texto: 'Reservar un turno', dato: 'menu:reservar' }],
        [{ texto: 'Cancelar un turno', dato: 'menu:cancelar' }],
      ],
    };
  }

  private reiniciar(c: ConversacionBot, negocioId?: string | null): void {
    if (negocioId !== undefined) {
      c.negocioId = negocioId;
    }
    c.paso = 'INICIO';
    c.datos = {};
  }

  // --- Reserva (CU 9, pasos 2 a 9) -------------------------------------

  /** CP-S5-22: lista los servicios que ofrece el negocio. */
  private async empezarReserva(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    const servicios = await serviciosOfrecidos(
      this.dataSource.manager,
      negocio.id,
    );
    if (servicios.length === 0) {
      this.reiniciar(c);
      return [
        {
          texto: `${negocio.nombre} todavía no tiene servicios para reservar. Comunicate con el negocio.`,
        },
      ];
    }
    c.paso = 'SERVICIO';
    c.datos = {};
    return [
      {
        texto: '¿Qué servicio querés reservar?',
        botones: servicios.map((servicio) => [
          {
            texto: `${servicio.nombre} (${servicio.duracionMin} min)`,
            dato: `srv:${servicio.id}`,
          },
        ]),
      },
    ];
  }

  private async elegirServicio(
    c: ConversacionBot,
    negocio: Negocio,
    servicioId: string,
  ): Promise<Respuesta> {
    const servicio = await this.servicio(negocio, servicioId);
    if (!servicio) {
      return [
        { texto: TEXTO.noVigente },
        ...(await this.empezarReserva(c, negocio)),
      ];
    }
    c.datos = { servicioId: servicio.id };
    return this.pedirProfesional(c, negocio);
  }

  /**
   * CU 9, paso 2 (RF-104): elegir un profesional o "Cualquiera". Si uno solo
   * realiza el servicio, no se pregunta (CP-S6-78).
   */
  private async pedirProfesional(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    c.datos = { servicioId: c.datos.servicioId };
    const profesionales = await this.profesionales(c, negocio);
    if (profesionales.length <= 1) {
      c.paso = 'FECHA';
      return this.listaFechas(c, negocio);
    }
    c.paso = 'PROFESIONAL';
    return [
      {
        texto: '¿Con quién querés atenderte?',
        botones: [
          [{ texto: TEXTO.cualquiera, dato: 'prof:todos' }],
          ...profesionales.map(({ id, nombreVisible }) => [
            { texto: nombreVisible, dato: `prof:${id}` },
          ]),
        ],
      },
    ];
  }

  private async elegirProfesional(
    c: ConversacionBot,
    negocio: Negocio,
    valor: string,
  ): Promise<Respuesta> {
    if (valor === 'todos') {
      c.datos = { ...c.datos, profesional: TEXTO.cualquiera };
    } else {
      const elegido = (await this.profesionales(c, negocio)).find(
        ({ id }) => id === valor,
      );
      if (!elegido) {
        return this.elegirOtroProfesional(c, negocio);
      }
      c.datos = {
        ...c.datos,
        profesionalId: elegido.id,
        profesional: elegido.nombreVisible,
      };
    }
    c.paso = 'FECHA';
    return this.listaFechas(c, negocio);
  }

  /** CU 9 (2a), CP-S6-80: avisa y vuelve a mostrar las opciones. */
  private async elegirOtroProfesional(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    return [
      { texto: TEXTO.profesionalNoDisponible },
      ...(await this.pedirProfesional(c, negocio)),
    ];
  }

  private async elegidoDisponible(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<boolean> {
    return (
      !c.datos.profesionalId ||
      (await this.profesionales(c, negocio)).length > 0
    );
  }

  /** Quiénes realizan el servicio; con uno elegido, solo ese. */
  private async profesionales(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Profesional[]> {
    const posibles = await profesionalesDelServicio(
      this.dataSource.manager,
      negocio,
      c.datos.servicioId,
    );
    const elegidoId = c.datos.profesionalId;
    return elegidoId ? posibles.filter(({ id }) => id === elegidoId) : posibles;
  }

  /**
   * Próximos días en que alguien atiende el servicio, de a 6 (mismo horizonte que la
   * web). Un día lleno se informa al elegirlo (CP-S5-35).
   */
  private async listaFechas(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    const servicio = await this.servicio(negocio, c.datos.servicioId);
    const profesionales = servicio ? await this.profesionales(c, negocio) : [];
    const hoy = ahoraEnUruguay().fecha;
    const limite = sumarDias(hoy, HORIZONTE_DIAS);
    const bloqueos = await bloqueosEntre(
      this.dataSource.manager,
      negocio.id,
      hoy,
      limite,
    );
    const atienden = (fecha: string) =>
      servicio !== null &&
      profesionales.some((profesional) =>
        atiendeEseDia(
          sinBloqueos(
            horarioDelDia(negocio, servicio, profesional, fecha),
            bloqueos,
            profesional.id,
            fecha,
          ),
        ),
      );
    const desde = c.datos.desde && c.datos.desde > hoy ? c.datos.desde : hoy;
    const fechas: string[] = [];
    let siguiente: string | null = null;
    for (let fecha = desde; fecha <= limite; fecha = sumarDias(fecha, 1)) {
      if (!atienden(fecha)) continue;
      if (fechas.length === FECHAS_POR_PAGINA) {
        siguiente = fecha;
        break;
      }
      fechas.push(fecha);
    }
    if (fechas.length === 0) {
      this.reiniciar(c);
      return [
        {
          texto: `${negocio.nombre} no tiene días de atención disponibles. Comunicate con el negocio.`,
        },
      ];
    }
    const botones: Boton[][] = pares(
      fechas.map((fecha) => ({ texto: fechaCorta(fecha), dato: `f:${fecha}` })),
    );
    if (siguiente) {
      botones.push([{ texto: 'Más fechas »', dato: `fmas:${siguiente}` }]);
    }
    return [{ texto: '¿Qué día te queda bien?', botones }];
  }

  private async elegirFecha(
    c: ConversacionBot,
    negocio: Negocio,
    fecha: string,
  ): Promise<Respuesta> {
    if (!FECHA.test(fecha)) {
      return [
        { texto: TEXTO.noVigente },
        ...(await this.listaFechas(c, negocio)),
      ];
    }
    c.datos = { ...c.datos, fecha };
    c.paso = 'HORARIO';
    return this.listaHorarios(c, negocio);
  }

  /** CP-S5-23: solo horarios libres, con las mismas reglas que la web. */
  private async listaHorarios(
    c: ConversacionBot,
    negocio: Negocio,
    aviso?: string,
  ): Promise<Respuesta> {
    const horarios = await this.horariosLibres(negocio, c.datos);
    if (horarios.length === 0) {
      c.paso = 'FECHA';
      return [
        {
          texto: `${aviso ? `${aviso} ` : ''}No quedan horarios disponibles el ${fechaLarga(c.datos.fecha)}. Elegí otro día.`,
        },
        ...(await this.listaFechas(c, negocio)),
      ];
    }
    const botones: Boton[][] = [];
    for (let i = 0; i < horarios.length; i += HORARIOS_POR_FILA) {
      botones.push(
        horarios
          .slice(i, i + HORARIOS_POR_FILA)
          .map((hora) => ({ texto: hora, dato: `h:${hora}` })),
      );
    }
    botones.push([{ texto: '« Otro día', dato: 'volver:fecha' }]);
    return [
      {
        texto: `${aviso ? `${aviso}\n\n` : ''}Horarios disponibles el ${fechaLarga(c.datos.fecha)}:`,
        botones,
      },
    ];
  }

  private async horariosLibres(
    negocio: Negocio,
    datos: Record<string, string>,
  ): Promise<string[]> {
    try {
      const disponibilidad = await this.reservas.disponibilidad(
        negocio.id,
        datos.servicioId,
        datos.fecha,
        datos.profesionalId,
      );
      return disponibilidad.horarios;
    } catch (error) {
      // Fecha fuera de rango o servicio dado de baja: no hay horarios.
      if (error instanceof HttpException) return [];
      throw error;
    }
  }

  private async elegirHorario(
    c: ConversacionBot,
    negocio: Negocio,
    hora: string,
  ): Promise<Respuesta> {
    const libres = await this.horariosLibres(negocio, c.datos);
    if (!libres.includes(hora)) {
      return this.listaHorarios(
        c,
        negocio,
        'Ese horario ya no está disponible. Elegí otro.',
      );
    }
    const politica = await this.reservas.politica(negocio.id);
    c.datos = { ...c.datos, horaInicio: hora, politicaId: politica.id };
    c.paso = 'CONSENTIMIENTO';
    return [this.mensajeClausula(politica.texto)];
  }

  /** CP-S5-27: la cláusula, con su finalidad, antes de pedir el teléfono. */
  private async clausula(negocio: Negocio): Promise<MensajeSaliente> {
    const politica = await this.reservas.politica(negocio.id);
    return this.mensajeClausula(politica.texto);
  }

  private mensajeClausula(texto: string): MensajeSaliente {
    return {
      texto: `Antes de pedirte tus datos, leé la cláusula de consentimiento:\n\n${texto}\n\n¿La aceptás?`,
      botones: [
        [
          { texto: 'Acepto', dato: 'cons:si' },
          { texto: 'No acepto', dato: 'cons:no' },
        ],
      ],
    };
  }

  private pedirNombre(): MensajeSaliente {
    return {
      texto: '¿A nombre de quién hacemos la reserva? Escribí tu nombre.',
    };
  }

  /** CP-S5-80: nombre obligatorio, hasta 100 caracteres (igual que la web). */
  private recibirNombre(c: ConversacionBot, texto: string): Respuesta {
    const nombre = texto.trim();
    if (nombre === '' || nombre.length > MAX_NOMBRE) {
      return [
        {
          texto:
            nombre === ''
              ? 'Necesitamos tu nombre para la reserva. Escribilo, por favor.'
              : `El nombre no puede superar los ${MAX_NOMBRE} caracteres. Escribilo de nuevo, por favor.`,
        },
      ];
    }
    c.datos = { ...c.datos, nombre };
    c.paso = 'CONTACTO';
    return [this.pedirContacto()];
  }

  private pedirContacto(): MensajeSaliente {
    return {
      texto:
        'Para identificarte necesitamos tu teléfono. Tocá «Compartir mi teléfono».',
      pedirContacto: TEXTO.compartirTelefono,
    };
  }

  /** Solo el contacto propio y uruguayo (CP-S5-31, RF-89). */
  private telefonoDelContacto(
    m: MensajeEntrante,
  ): { telefono: string } | { error: string } {
    if (!m.contacto || m.contacto.usuarioId !== m.remitenteId) {
      return { error: TEXTO.contactoAjeno };
    }
    const telefono = normalizarTelefono(m.contacto.telefono);
    return telefono ? { telefono } : { error: TEXTO.telefonoInvalido };
  }

  private async recibirContacto(
    c: ConversacionBot,
    negocio: Negocio,
    m: MensajeEntrante,
  ): Promise<Respuesta> {
    const resultado = this.telefonoDelContacto(m);
    if ('error' in resultado) {
      return [
        { texto: resultado.error, pedirContacto: TEXTO.compartirTelefono },
      ];
    }
    c.datos = { ...c.datos, telefono: resultado.telefono };
    if (await this.pagoEnLineaPosible(negocio, c.datos.servicioId)) {
      c.paso = 'PAGO';
      return [await this.formasDePago(c, negocio)];
    }
    c.datos = { ...c.datos, metodoPago: MetodoPago.EFECTIVO };
    c.paso = 'CONFIRMACION';
    return [await this.resumen(c, negocio)];
  }

  private async pagoEnLineaPosible(
    negocio: Negocio,
    servicioId: string,
  ): Promise<boolean> {
    const servicio = await this.servicio(negocio, servicioId);
    return this.mp.configurado() && Number(servicio?.precio) > 0;
  }

  /** CP-S5-37: en línea (si el servicio tiene precio) o en efectivo. */
  private async formasDePago(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<MensajeSaliente> {
    const servicio = await this.servicio(negocio, c.datos.servicioId);
    return {
      texto: `¿Cómo querés pagar? El servicio cuesta $ ${Number(servicio?.precio).toLocaleString('es-UY')}.`,
      botones: [
        [{ texto: 'En línea con Mercado Pago', dato: 'pago:MP' }],
        [{ texto: 'En efectivo en el negocio', dato: 'pago:EF' }],
      ],
    };
  }

  /** Solo lo que eligió el cliente, nunca datos de su ficha (CP-S5-32). */
  private async resumen(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<MensajeSaliente> {
    const servicio = await this.servicio(negocio, c.datos.servicioId);
    const pago =
      (c.datos.metodoPago as MetodoPago) === MetodoPago.MERCADO_PAGO
        ? 'en línea con Mercado Pago'
        : 'en efectivo en el negocio';
    return {
      texto: [
        'Revisá tu reserva:',
        `• Servicio: ${servicio?.nombre ?? ''}`,
        ...(c.datos.profesional
          ? [`• Profesional: ${c.datos.profesional}`]
          : []),
        `• Día y hora: ${fechaLarga(c.datos.fecha)} a las ${c.datos.horaInicio}`,
        `• A nombre de: ${c.datos.nombre}`,
        `• Pago: ${pago}`,
        '',
        '¿Confirmás la reserva?',
      ].join('\n'),
      botones: [
        [
          { texto: 'Confirmar', dato: 'conf:si' },
          { texto: 'Cancelar', dato: 'conf:no' },
        ],
      ],
    };
  }

  /**
   * Reserva con la lógica compartida con la web (CU 9, pasos 8 y 9): mismo
   * bloqueo de agenda, consentimiento en la misma transacción y mismo tope.
   */
  private async confirmarReserva(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    const d = c.datos;
    try {
      const reserva = await this.reservas.reservar(
        negocio.id,
        {
          servicioId: d.servicioId,
          profesionalId: d.profesionalId,
          fecha: d.fecha,
          horaInicio: d.horaInicio,
          nombre: d.nombre,
          telefono: d.telefono,
          politicaId: d.politicaId,
          metodoPago: d.metodoPago,
        },
        { canal: Canal.TELEGRAM, telegramChatId: c.chatId },
      );
      this.reiniciar(c);
      const cuando = `${reserva.servicio}${conProfesional(reserva.profesional)} el ${fechaLarga(reserva.fecha)} a las ${reserva.horaInicio} en ${negocio.nombre}`;
      if (reserva.urlPago) {
        return [
          {
            texto: `Reservamos tu horario por ${RETENCION_MIN} minutos: ${cuando}. Para confirmar el turno, pagá con el botón. Te avisamos por acá cuando se acredite el pago.`,
            botones: [
              [{ texto: 'Pagar con Mercado Pago', url: reserva.urlPago }],
            ],
          },
        ];
      }
      return [
        {
          texto: `¡Listo! Tu turno quedó confirmado: ${cuando}. Pagás en efectivo en el negocio. Si necesitás cancelarlo, escribí /cancelar.`,
        },
      ];
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return this.reservaRechazada(c, negocio, error);
    }
  }

  private async reservaRechazada(
    c: ConversacionBot,
    negocio: Negocio,
    error: HttpException,
  ): Promise<Respuesta> {
    const cuerpo = error.getResponse() as {
      motivo?: string;
      message?: string;
      campos?: { mensaje: string }[];
    };
    switch (cuerpo.motivo) {
      case 'HORARIO_NO_DISPONIBLE':
        // CU 9 (3a), CP-S5-33 y 34: otro cliente tomó el horario.
        c.paso = 'HORARIO';
        return this.listaHorarios(
          c,
          negocio,
          'Ese horario se ocupó recién y no pudimos reservarlo. Elegí otro.',
        );
      case 'PROFESIONAL_NO_DISPONIBLE':
        return this.elegirOtroProfesional(c, negocio);
      case 'PAGO_EN_LINEA_NO_DISPONIBLE':
        c.datos = { ...c.datos, metodoPago: MetodoPago.EFECTIVO };
        c.paso = 'CONFIRMACION';
        return [
          { texto: cuerpo.message ?? TEXTO.error },
          await this.resumen(c, negocio),
        ];
      case 'LIMITE_RESERVAS':
        this.reiniciar(c);
        return [{ texto: cuerpo.message ?? TEXTO.error }];
      default:
        this.reiniciar(c);
        return [
          {
            texto: `No pudimos hacer la reserva: ${cuerpo.campos?.[0]?.mensaje ?? cuerpo.message ?? 'revisá los datos'}. Escribí /reservar para empezar de nuevo.`,
          },
        ];
    }
  }

  // --- Cancelación por el cliente (CU 9 1s, RF-32, RF-35) ---------------

  private async empezarCancelacion(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    const cliente = await this.dataSource
      .getRepository(Cliente)
      .findOneBy({ negocioId: negocio.id, telegramChatId: c.chatId });
    if (!cliente) {
      c.paso = 'CANCELAR_CONTACTO';
      c.datos = {};
      return [
        {
          texto:
            'Para buscar tus turnos necesitamos tu teléfono. Tocá «Compartir mi teléfono».',
          pedirContacto: TEXTO.compartirTelefono,
        },
      ];
    }
    return this.listarTurnos(c, negocio, cliente);
  }

  private async identificarParaCancelar(
    c: ConversacionBot,
    negocio: Negocio,
    m: MensajeEntrante,
  ): Promise<Respuesta> {
    const resultado = this.telefonoDelContacto(m);
    if ('error' in resultado) {
      return [
        { texto: resultado.error, pedirContacto: TEXTO.compartirTelefono },
      ];
    }
    const cliente = await this.dataSource
      .getRepository(Cliente)
      .findOneBy({ negocioId: negocio.id, telefono: resultado.telefono });
    if (!cliente) {
      // Mismo mensaje que sin turnos: no revela si el teléfono existe (RNF-33).
      return this.sinTurnos(c, negocio);
    }
    await this.dataSource
      .getRepository(Cliente)
      .update(cliente.id, { telegramChatId: c.chatId });
    return this.listarTurnos(c, negocio, cliente);
  }

  /** CP-S5-42: solo los turnos futuros de este cliente. */
  private async listarTurnos(
    c: ConversacionBot,
    negocio: Negocio,
    cliente: Cliente,
  ): Promise<Respuesta> {
    const turnos = (
      await this.dataSource.getRepository(Turno).find({
        where: turnosQueOcupan({
          negocioId: negocio.id,
          clienteId: cliente.id,
        }),
        relations: { servicio: true },
        order: { fecha: 'ASC', horaInicio: 'ASC' },
      })
    ).filter((turno) => minutosHasta(turno.fecha, turno.horaInicio) > 0);
    if (turnos.length === 0) {
      return this.sinTurnos(c, negocio);
    }
    c.paso = 'CANCELAR_ELEGIR';
    c.datos = { clienteId: cliente.id };
    return [
      {
        texto: '¿Qué turno querés cancelar?',
        botones: [
          ...turnos.map((turno) => [
            {
              texto: `${fechaCorta(turno.fecha)} ${turno.horaInicio.slice(0, 5)} · ${turno.servicio.nombre}`,
              dato: `ct:${turno.id}`,
            },
          ]),
          [{ texto: 'No cancelar', dato: 'cc:no' }],
        ],
      },
    ];
  }

  /** CP-S5-43. */
  private sinTurnos(c: ConversacionBot, negocio: Negocio): Respuesta {
    this.reiniciar(c);
    return [
      {
        texto: `No tenés turnos próximos para cancelar en ${negocio.nombre}.`,
      },
    ];
  }

  private async turnoDelCliente(
    negocio: Negocio,
    clienteId: string,
    turnoId: string,
  ): Promise<Turno | null> {
    if (!/^[0-9a-f-]{36}$/i.test(turnoId ?? '')) return null;
    const turno = await this.dataSource.getRepository(Turno).findOne({
      where: turnosQueOcupan({ id: turnoId, negocioId: negocio.id, clienteId }),
      relations: { servicio: true },
    });
    return turno && minutosHasta(turno.fecha, turno.horaInicio) > 0
      ? turno
      : null;
  }

  private async elegirTurnoACancelar(
    c: ConversacionBot,
    negocio: Negocio,
    turnoId: string,
  ): Promise<Respuesta> {
    const turno = await this.turnoDelCliente(
      negocio,
      c.datos.clienteId,
      turnoId,
    );
    if (!turno) {
      return [
        { texto: TEXTO.noVigente },
        ...(await this.empezarCancelacion(c, negocio)),
      ];
    }
    return this.confirmarCancelacion(c, negocio, turno);
  }

  /**
   * Cancelación desde el botón del recordatorio de 24 horas (CU 10, pasos 3
   * a 5). Vale aunque el chat esté hablando con otro negocio.
   */
  private async cancelarDesdeRecordatorio(
    c: ConversacionBot,
    turnoId: string,
  ): Promise<Respuesta> {
    const turno = /^[0-9a-f-]{36}$/i.test(turnoId)
      ? await this.dataSource.getRepository(Turno).findOne({
          where: { id: turnoId, cliente: { telegramChatId: c.chatId } },
          relations: { servicio: true, negocio: true },
        })
      : null;
    if (!turno) {
      return [{ texto: TEXTO.noVigente }];
    }
    this.reiniciar(c, turno.negocioId);
    c.datos = { clienteId: turno.clienteId };
    if (turno.estado === EstadoTurno.CANCELADO) {
      this.reiniciar(c);
      return [{ texto: TEXTO.yaCancelado }];
    }
    const vigente = await this.turnoDelCliente(
      turno.negocio,
      turno.clienteId,
      turno.id,
    );
    if (!vigente) {
      this.reiniciar(c);
      return [{ texto: TEXTO.noVigente }];
    }
    return this.confirmarCancelacion(c, turno.negocio, vigente);
  }

  private confirmarCancelacion(
    c: ConversacionBot,
    negocio: Negocio,
    turno: Turno,
  ): Respuesta {
    if (!this.cancelableAhora(turno)) {
      return this.fueraDeLimite(c, negocio);
    }
    c.datos = { ...c.datos, turnoId: turno.id };
    c.paso = 'CANCELAR_CONFIRMAR';
    return [
      {
        texto: `¿Cancelás tu turno de ${turno.servicio.nombre} el ${fechaLarga(turno.fecha)} a las ${turno.horaInicio.slice(0, 5)}?`,
        botones: [
          [
            { texto: 'Sí, cancelar', dato: 'cc:si' },
            { texto: 'No', dato: 'cc:no' },
          ],
        ],
      },
    ];
  }

  /**
   * RF-35: hasta 23 horas antes. Si el negocio cambió la fecha, la hora o el
   * servicio, el cliente puede cancelar hasta el inicio (decisión del sprint).
   */
  private cancelableAhora(turno: Turno): boolean {
    return turno.cambiadoPorNegocio
      ? minutosHasta(turno.fecha, turno.horaInicio) > 0
      : cancelacionPermitida(turno.fecha, turno.horaInicio);
  }

  /** CP-S5-44: con menos de 23 horas, el turno sigue confirmado. */
  private fueraDeLimite(c: ConversacionBot, negocio: Negocio): Respuesta {
    this.reiniciar(c);
    const contacto = negocio.contacto ? `: ${negocio.contacto}` : '';
    return [
      {
        texto: `Ese turno ya no se puede cancelar por acá: los turnos se cancelan hasta ${HORAS_LIMITE_CANCELACION} horas antes. Comunicate con el negocio${contacto}.`,
      },
    ];
  }

  /** CP-S5-41: cancela, libera el horario y el turno figura como cancelado. */
  private async cancelarTurno(
    c: ConversacionBot,
    negocio: Negocio,
  ): Promise<Respuesta> {
    const resultado = await this.dataSource.transaction(async (em) => {
      const turno = await em.findOne(Turno, {
        where: {
          id: c.datos.turnoId,
          negocioId: negocio.id,
          clienteId: c.datos.clienteId,
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (turno?.estado === EstadoTurno.CANCELADO) {
        return 'YA_CANCELADO' as const;
      }
      const ocupa =
        turno && (await em.existsBy(Turno, turnosQueOcupan({ id: turno.id })));
      if (
        !turno ||
        !ocupa ||
        minutosHasta(turno.fecha, turno.horaInicio) <= 0
      ) {
        return 'NO_VIGENTE' as const;
      }
      if (!this.cancelableAhora(turno)) {
        return 'FUERA_DE_LIMITE' as const;
      }
      await em.update(Turno, turno.id, {
        estado: EstadoTurno.CANCELADO,
        retenidoHasta: null,
      });
      // RF-36: aviso al negocio, una sola vez por turno (CP-S5-67).
      await em
        .createQueryBuilder()
        .insert()
        .into(Notificacion)
        .values({
          negocioId: negocio.id,
          turnoId: turno.id,
          tipo: TipoNotificacion.CANCELACION_CLIENTE,
        })
        .orIgnore()
        .execute();
      turno.servicio = await em.findOneByOrFail(Servicio, {
        id: turno.servicioId,
      });
      return turno;
    });
    if (resultado === 'NO_VIGENTE') {
      this.reiniciar(c);
      return [{ texto: TEXTO.noVigente }];
    }
    if (resultado === 'YA_CANCELADO') {
      this.reiniciar(c);
      return [{ texto: TEXTO.yaCancelado }];
    }
    if (resultado === 'FUERA_DE_LIMITE') {
      return this.fueraDeLimite(c, negocio);
    }
    this.reiniciar(c);
    return [
      {
        texto: `Listo, cancelamos tu turno de ${resultado.servicio.nombre} del ${fechaLarga(resultado.fecha)} a las ${resultado.horaInicio.slice(0, 5)}. El horario quedó libre.`,
      },
    ];
  }

  private noCancelar(c: ConversacionBot): Respuesta {
    this.reiniciar(c);
    return [{ texto: 'Perfecto, no cancelamos nada.' }];
  }

  // --- Avisos del pago en línea (CP-S5-39, 40) --------------------------

  private async avisarPago(resultado: ResultadoPago): Promise<void> {
    const turno = await this.dataSource.getRepository(Turno).findOne({
      where: { id: resultado.turnoId },
      relations: {
        cliente: true,
        servicio: true,
        negocio: true,
        profesional: true,
      },
    });
    const chatId = turno?.cliente.telegramChatId;
    if (!turno || turno.canal !== Canal.TELEGRAM || !chatId) {
      return;
    }
    const quien = conProfesional(
      await nombreSiHayVarios(
        this.dataSource.manager,
        turno.negocioId,
        turno.profesional,
      ),
    );
    const cuando = `${turno.servicio.nombre}${quien} el ${fechaLarga(turno.fecha)} a las ${turno.horaInicio.slice(0, 5)} en ${turno.negocio.nombre}`;
    const texto = {
      CONFIRMADO: `¡Pago acreditado! Tu turno quedó confirmado: ${cuando}. Si necesitás cancelarlo, escribí /cancelar.`,
      RECHAZADO: `El pago no se completó, así que el turno de ${cuando} no quedó confirmado y el horario se liberó. Podés reintentar el pago desde el mismo enlace mientras el horario siga libre, o escribir /reservar.`,
      PAGO_A_DEVOLVER: `El pago se acreditó, pero el horario de ${cuando} ya no estaba disponible, así que el turno no quedó confirmado. El negocio se va a comunicar con vos para devolverte el dinero.`,
    }[resultado.resultado];
    await this.enviar(chatId, { texto });
  }

  private servicio(
    negocio: Negocio,
    servicioId: string | undefined,
  ): Promise<Servicio | null> {
    if (!/^[0-9a-f-]{36}$/i.test(servicioId ?? '')) {
      return Promise.resolve(null);
    }
    return this.dataSource.getRepository(Servicio).findOneBy({
      id: servicioId,
      negocioId: negocio.id,
      activo: true,
    });
  }
}

/** "srv:abc" → ["srv", "abc"]; respeta los ":" del valor (horas). */
function partir(dato: string): [string, string] {
  const i = dato.indexOf(':');
  return i < 0 ? [dato, ''] : [dato.slice(0, i), dato.slice(i + 1)];
}

/** Agrupa botones de a dos por fila. */
function pares(botones: Boton[]): Boton[][] {
  const filas: Boton[][] = [];
  for (let i = 0; i < botones.length; i += 2) {
    filas.push(botones.slice(i, i + 2));
  }
  return filas;
}
