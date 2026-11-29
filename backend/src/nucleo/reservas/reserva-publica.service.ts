import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { ConsentimientoService } from '../../consentimiento/consentimiento.service';
import { ConsentimientoInformado } from '../../consentimiento/entities/consentimiento-informado.entity';
import { EstadoConsentimiento } from '../../consentimiento/entities/estado-consentimiento';
import {
  DestinatarioPolitica,
  PoliticaPrivacidad,
} from '../../consentimiento/entities/politica-privacidad.entity';
import {
  ahoraEnUruguay,
  aHora,
  aMinutos,
  bloquearFechas,
  diaDeLaSemana,
} from '../agenda/disponibilidad';
import { horariosLibres } from '../agenda/horarios-libres';
import { turnosQueOcupan } from '../agenda/vigencia';
import {
  MENSAJE_TELEFONO_INVALIDO,
  normalizarTelefono,
} from '../clientes/telefono';
import { Cliente } from '../entities/cliente.entity';
import { Canal, EstadoPago, EstadoTurno, MetodoPago } from '../entities/enums';
import { Negocio } from '../entities/negocio.entity';
import { NegocioFoto } from '../entities/negocio-foto.entity';
import { Pago } from '../entities/pago.entity';
import { Servicio } from '../entities/servicio.entity';
import { Turno } from '../entities/turno.entity';
import type {
  ErrorCampo,
  HorarioDisponible,
} from '../negocios/negocio.validacion';
import {
  motivoNoDisponible,
  Ocupado,
  rangoDelTurno,
  validarFecha,
  validarHora,
} from '../turnos/turno.validacion';

/** Se puede reservar desde hoy hasta 60 días hacia adelante. */
export const HORIZONTE_DIAS = 60;

/** Turnos futuros que un mismo teléfono puede tener reservados por la web en un negocio (RNF-11). */
export const MAX_RESERVAS_WEB_POR_TELEFONO = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NOMBRE = 100;
const MAX_NOTA = 500;

export type DatosReserva = Record<string, unknown>;

/** Lo que vuelve al cliente: solo su reserva, nunca datos de su ficha (RNF-33). */
export interface ReservaCreada {
  reservaId: string;
  estado: EstadoTurno;
  metodoPago: MetodoPago;
  estadoPago: EstadoPago;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  servicio: string;
}

export interface PoliticaCliente {
  id: string;
  version: string;
  texto: string;
}

function textoOpcional(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
}

/** Valida los datos del formulario (CP-S4-14, CP-S4-15) antes de tocar la base. */
function validarReserva(datos: DatosReserva): ErrorCampo[] {
  const errores: (ErrorCampo | null)[] = [
    typeof datos.servicioId === 'string' && UUID.test(datos.servicioId)
      ? null
      : { campo: 'servicioId', mensaje: 'Elegí el servicio' },
    validarFecha(datos.fecha),
    validarHora(datos.horaInicio),
    typeof datos.nombre === 'string' && datos.nombre.trim() !== ''
      ? datos.nombre.trim().length > MAX_NOMBRE
        ? {
            campo: 'nombre',
            mensaje: `El nombre no puede superar los ${MAX_NOMBRE} caracteres`,
          }
        : null
      : { campo: 'nombre', mensaje: 'Ingresá tu nombre' },
    normalizarTelefono(datos.telefono)
      ? null
      : { campo: 'telefono', mensaje: MENSAJE_TELEFONO_INVALIDO },
    datos.nota === undefined ||
    datos.nota === null ||
    (typeof datos.nota === 'string' && datos.nota.length <= MAX_NOTA)
      ? null
      : {
          campo: 'nota',
          mensaje: `La nota no puede superar los ${MAX_NOTA} caracteres`,
        },
    typeof datos.politicaId === 'string' && UUID.test(datos.politicaId)
      ? null
      : {
          campo: 'consentimiento',
          mensaje:
            'Para reservar tenés que aceptar la cláusula de consentimiento',
        },
    Object.values(MetodoPago).includes(datos.metodoPago as MetodoPago)
      ? null
      : { campo: 'metodoPago', mensaje: 'Elegí la forma de pago' },
  ];
  return errores.filter((error) => error !== null);
}

function invalido(campos: ErrorCampo[]): BadRequestException {
  return new BadRequestException({
    message: 'Revisá los datos de la reserva',
    campos,
  });
}

/** Lo que ve un visitante sin cuenta: solo datos públicos del negocio (RF-27, RF-28). */
export interface NegocioPublico {
  id: string;
  nombre: string;
  direccion: string | null;
  contacto: string | null;
  tieneFoto: boolean;
  servicios: {
    id: string;
    nombre: string;
    duracionMin: number;
    precio: string | null;
  }[];
  /** Se habilita con la integración de Mercado Pago (CU 8). */
  pagoEnLinea: boolean;
}

export interface DisponibilidadPublica {
  fecha: string;
  /** Falso si el negocio no atiende ese día de la semana (CP-S4-08). */
  atiende: boolean;
  horarios: string[];
}

/** Suma días a una fecha "AAAA-MM-DD" sin depender de la zona horaria. */
export function sumarDias(fecha: string, dias: number): string {
  const fechaUtc = new Date(`${fecha}T00:00:00Z`);
  fechaUtc.setUTCDate(fechaUtc.getUTCDate() + dias);
  return fechaUtc.toISOString().slice(0, 10);
}

function fechaInvalida(mensaje: string): BadRequestException {
  return new BadRequestException({
    message: mensaje,
    campos: [{ campo: 'fecha', mensaje }],
  });
}

/** Formulario público de reserva (CU 7): consulta sin sesión. */
@Injectable()
export class ReservaPublicaService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly consentimiento: ConsentimientoService,
  ) {}

  /** Cláusula vigente para clientes, con el nombre del negocio (CU 7 paso 7, RF-76). */
  async politica(negocioId: string): Promise<PoliticaCliente> {
    const negocio = await this.negocioActivo(negocioId);
    const politica = await this.consentimiento.obtenerPoliticaVigente(
      DestinatarioPolitica.CLIENTE,
    );
    return {
      id: politica.id,
      version: politica.version,
      texto: politica.texto.replaceAll('{negocio}', negocio.nombre),
    };
  }

  /**
   * Reserva web (CU 7, pasos 7 a 9). Consentimiento, cliente, turno y pago se
   * guardan en una sola transacción: si el horario se ocupó o algo falla, no
   * queda ningún dato (RF-79). Sin consentimiento aceptado no se llama acá.
   */
  async reservar(
    negocioId: string,
    datos: DatosReserva,
  ): Promise<ReservaCreada> {
    const errores = validarReserva(datos);
    if (errores.length > 0) {
      throw invalido(errores);
    }
    const fecha = datos.fecha as string;
    const horaInicio = datos.horaInicio as string;
    const ahora = ahoraEnUruguay();
    if (
      fecha < ahora.fecha ||
      (fecha === ahora.fecha && horaInicio <= ahora.hora) ||
      fecha > sumarDias(ahora.fecha, HORIZONTE_DIAS)
    ) {
      throw invalido([
        {
          campo: 'horaInicio',
          mensaje: `Elegí un horario entre ahora y los próximos ${HORIZONTE_DIAS} días`,
        },
      ]);
    }
    if (datos.metodoPago === MetodoPago.MERCADO_PAGO) {
      // Hasta la integración con Mercado Pago (CU 8), solo efectivo (CP-S4-37).
      throw new ConflictException({
        message:
          'El pago en línea no está disponible en este momento. Podés reservar y pagar en efectivo.',
        motivo: 'PAGO_EN_LINEA_NO_DISPONIBLE',
      });
    }
    const nombre = (datos.nombre as string).trim();
    const telefono = normalizarTelefono(datos.telefono) as string;

    return this.dataSource.transaction(async (em) => {
      const negocio = await this.negocioActivo(negocioId, em);
      const servicio = await em.findOneBy(Servicio, {
        id: datos.servicioId as string,
        negocioId: negocio.id,
        activo: true,
      });
      if (!servicio) {
        throw invalido([
          { campo: 'servicioId', mensaje: 'El servicio elegido no existe' },
        ]);
      }
      // Se registra la versión que el cliente vio, aunque ya haya otra (RNF-15).
      const politica = await em.findOneBy(PoliticaPrivacidad, {
        id: datos.politicaId as string,
        destinatario: DestinatarioPolitica.CLIENTE,
      });
      if (!politica) {
        throw invalido([
          {
            campo: 'consentimiento',
            mensaje:
              'Para reservar tenés que aceptar la cláusula de consentimiento',
          },
        ]);
      }

      // Agenda del día y teléfono bloqueados hasta el fin de la transacción
      // (CU 7, 4a; tope por teléfono). Siempre en este orden: fechas, teléfono.
      await bloquearFechas(em, negocio.id, [fecha]);
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `telefono:${negocio.id}:${telefono}`,
      ]);
      await this.exigirHorarioLibre(em, negocio, fecha, horaInicio, servicio);

      // RF-89, RF-90: busca al cliente por teléfono o lo crea. Una ficha
      // existente no se modifica, aunque el nombre sea otro (RNF-33).
      await em
        .createQueryBuilder()
        .insert()
        .into(Cliente)
        .values({ negocioId: negocio.id, nombre, telefono })
        .orIgnore()
        .execute();
      const cliente = await em.findOneByOrFail(Cliente, {
        negocioId: negocio.id,
        telefono,
      });
      await this.exigirBajoElTope(em, negocio.id, cliente.id);

      await em.save(
        em.create(ConsentimientoInformado, {
          politicaId: politica.id,
          clienteId: cliente.id,
          estado: EstadoConsentimiento.ACEPTADO,
        }),
      );
      const turno = await em.save(
        em.create(Turno, {
          negocioId: negocio.id,
          clienteId: cliente.id,
          servicioId: servicio.id,
          fecha,
          horaInicio,
          horaFin: aHora(rangoDelTurno(horaInicio, servicio.duracionMin).fin),
          // CU 8 (2s): en efectivo, el turno se confirma de inmediato.
          estado: EstadoTurno.CONFIRMADO,
          canal: Canal.WEB,
          notaCliente: textoOpcional(datos.nota),
          nombreInformado: nombre,
        }),
      );
      const pago = await em.save(
        em.create(Pago, {
          turnoId: turno.id,
          monto: servicio.precio,
          metodo: MetodoPago.EFECTIVO,
          estado: EstadoPago.PENDIENTE,
        }),
      );

      return {
        reservaId: turno.id,
        estado: turno.estado,
        metodoPago: pago.metodo,
        estadoPago: pago.estado,
        fecha: turno.fecha,
        horaInicio: turno.horaInicio.slice(0, 5),
        horaFin: turno.horaFin.slice(0, 5),
        servicio: servicio.nombre,
      };
    });
  }

  /** CU 7 (4a): si el horario ya no está libre, se informa con la lista actualizada. */
  private async exigirHorarioLibre(
    em: EntityManager,
    negocio: Negocio,
    fecha: string,
    horaInicio: string,
    servicio: Servicio,
  ): Promise<void> {
    const horario = (negocio.horarioDisponible ?? {}) as HorarioDisponible;
    const ocupados: Ocupado[] = (
      await em.findBy(Turno, turnosQueOcupan({ negocioId: negocio.id, fecha }))
    ).map((turno) => ({
      id: turno.id,
      inicio: aMinutos(turno.horaInicio),
      fin: aMinutos(turno.horaFin),
    }));
    const motivo = motivoNoDisponible(
      horario,
      fecha,
      rangoDelTurno(horaInicio, servicio.duracionMin),
      ocupados,
    );
    if (!motivo) {
      return;
    }
    const ahora = ahoraEnUruguay();
    throw new ConflictException({
      message: 'Ese horario ya no está disponible. Elegí otro.',
      motivo: 'HORARIO_NO_DISPONIBLE',
      horarios: horariosLibres(
        horario,
        fecha,
        servicio.duracionMin,
        ocupados,
        fecha === ahora.fecha ? aMinutos(ahora.hora) + 1 : 0,
      ),
    });
  }

  /** Tope de turnos futuros reservados por la web con un mismo teléfono (RNF-11). */
  private async exigirBajoElTope(
    em: EntityManager,
    negocioId: string,
    clienteId: string,
  ): Promise<void> {
    const ahora = ahoraEnUruguay();
    const futuros = (
      await em.findBy(
        Turno,
        turnosQueOcupan({ negocioId, clienteId, canal: Canal.WEB }),
      )
    ).filter(
      (turno) =>
        turno.fecha > ahora.fecha ||
        (turno.fecha === ahora.fecha &&
          turno.horaInicio.slice(0, 5) > ahora.hora),
    );
    if (futuros.length >= MAX_RESERVAS_WEB_POR_TELEFONO) {
      // Sin detalles: no se revela nada sobre el titular del teléfono (RNF-33).
      throw new ConflictException({
        message:
          'No es posible reservar más turnos por la web con este teléfono. Comunicate con el negocio.',
        motivo: 'LIMITE_RESERVAS',
      });
    }
  }

  async negocio(negocioId: string): Promise<NegocioPublico> {
    const negocio = await this.negocioActivo(negocioId);
    const [servicios, tieneFoto] = await Promise.all([
      this.dataSource.getRepository(Servicio).find({
        where: { negocioId: negocio.id, activo: true },
        order: { nombre: 'ASC' },
      }),
      this.dataSource
        .getRepository(NegocioFoto)
        .existsBy({ negocioId: negocio.id }),
    ]);
    return {
      id: negocio.id,
      nombre: negocio.nombre,
      direccion: negocio.direccion,
      contacto: negocio.contacto,
      tieneFoto,
      servicios: servicios.map((servicio) => ({
        id: servicio.id,
        nombre: servicio.nombre,
        duracionMin: servicio.duracionMin,
        precio: servicio.precio,
      })),
      pagoEnLinea: false,
    };
  }

  async foto(negocioId: string): Promise<NegocioFoto> {
    const negocio = await this.negocioActivo(negocioId);
    const foto = await this.dataSource
      .getRepository(NegocioFoto)
      .findOneBy({ negocioId: negocio.id });
    if (!foto) {
      throw new NotFoundException('El negocio no tiene foto');
    }
    return foto;
  }

  /** Horarios libres de un servicio en una fecha (RF-29, CU 7 paso 3). */
  async disponibilidad(
    negocioId: string,
    servicioId: unknown,
    fecha: unknown,
  ): Promise<DisponibilidadPublica> {
    const negocio = await this.negocioActivo(negocioId);
    if (validarFecha(fecha)) {
      throw fechaInvalida('Elegí una fecha válida');
    }
    const dia = fecha as string;
    const ahora = ahoraEnUruguay();
    if (dia < ahora.fecha || dia > sumarDias(ahora.fecha, HORIZONTE_DIAS)) {
      throw fechaInvalida(
        `Elegí una fecha entre hoy y los próximos ${HORIZONTE_DIAS} días`,
      );
    }
    const servicio =
      typeof servicioId === 'string' && UUID.test(servicioId)
        ? await this.dataSource.getRepository(Servicio).findOneBy({
            id: servicioId,
            negocioId: negocio.id,
            activo: true,
          })
        : null;
    if (!servicio) {
      throw new NotFoundException('El servicio elegido no existe');
    }

    const horario = (negocio.horarioDisponible ?? {}) as HorarioDisponible;
    const atiende = (horario[diaDeLaSemana(dia)] ?? []).length > 0;
    if (!atiende) {
      return { fecha: dia, atiende, horarios: [] };
    }
    const ocupados = await this.dataSource
      .getRepository(Turno)
      .findBy(turnosQueOcupan({ negocioId: negocio.id, fecha: dia }));
    return {
      fecha: dia,
      atiende,
      horarios: horariosLibres(
        horario,
        dia,
        servicio.duracionMin,
        ocupados.map((turno) => ({
          id: turno.id,
          inicio: aMinutos(turno.horaInicio),
          fin: aMinutos(turno.horaFin),
        })),
        dia === ahora.fecha ? aMinutos(ahora.hora) + 1 : 0,
      ),
    };
  }

  /** CP-S4-02: un enlace inexistente o mal formado responde lo mismo. */
  private async negocioActivo(
    negocioId: string,
    em: EntityManager = this.dataSource.manager,
  ): Promise<Negocio> {
    const negocio = UUID.test(negocioId)
      ? await em.findOneBy(Negocio, { id: negocioId, activo: true })
      : null;
    if (!negocio) {
      throw new NotFoundException('No encontramos el negocio');
    }
    return negocio;
  }
}
