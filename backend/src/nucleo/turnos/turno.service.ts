import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';
import { Cliente } from '../entities/cliente.entity';
import {
  Canal,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  ResultadoTurno,
  EstadoMensajeTurno,
  TipoMensajeTurno,
} from '../entities/enums';
import { Pago } from '../entities/pago.entity';
import { MensajeTurno } from '../entities/mensaje-turno.entity';
import { Negocio } from '../entities/negocio.entity';
import { Servicio } from '../entities/servicio.entity';
import { Turno } from '../entities/turno.entity';
import {
  ahoraEnUruguay,
  aHora,
  aMinutos,
  bloquearFechas,
} from '../agenda/disponibilidad';
import {
  agendasDelDia,
  asignarProfesional,
  type MotivoSinLugar,
  enLaAgendaDe,
  porIncorporacion,
  profesionalesDelServicio,
  sigueAtendiendo,
  sugerirEntreAgendas,
} from '../agenda/agenda-profesionales';
import { turnosQueOcupan } from '../agenda/vigencia';
import { Profesional } from '../entities/profesional.entity';
import {
  MENSAJE_TELEFONO_INVALIDO,
  normalizarTelefono,
} from '../clientes/telefono';
import type { ErrorCampo } from '../negocios/negocio.validacion';
import { rangoDelTurno, validarFecha, validarHora } from './turno.validacion';

export type DatosTurno = Record<string, unknown>;

export interface TurnoVista {
  id: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  estado: EstadoTurno;
  canal: Canal;
  notaCliente: string | null;
  /** Nombre que escribió el cliente en la reserva web (puede diferir de su ficha). */
  nombreInformado: string | null;
  cliente: { id: string; nombre: string; telefono: string };
  servicio: { id: string; nombre: string; duracionMin: number };
  /** Quién lo atiende (RF-102). */
  profesional: { id: string; nombre: string };
  /**
   * Estado de pago (RF-40): sin pago (turnos manuales), efectivo pendiente,
   * en línea pendiente o aprobado. Un turno cancelado con pago aprobado es un
   * pago a devolver.
   */
  pago: { metodo: MetodoPago; estado: EstadoPago } | null;
  /** Cierre (CU 22): nulo hasta que se cierra. */
  resultado: ResultadoTurno | null;
  notaCierre: string | null;
  fechaCierre: Date | null;
  /**
   * Último aviso al cliente por un alta, cambio o cancelación del negocio:
   * enviado, fallido o sin Telegram vinculado; nulo si no hubo aviso.
   */
  avisoCliente: EstadoMensajeTurno | null;
  /**
   * Se cobra fuera de la agenda, por ejemplo con el presupuesto de un
   * tratamiento: no se le registra un cobro propio.
   */
  cobroAparte: boolean;
}

/** Profesionales para el filtro de la agenda y el alta de turnos (RF-105). */
export interface ProfesionalesAgenda {
  /** Verdadero si quien consulta solo ve su agenda. */
  agendaPropia: boolean;
  /** `servicioIds` nulo: realiza todos los servicios. */
  profesionales: {
    id: string;
    nombre: string;
    servicioIds: string[] | null;
  }[];
}

/** Algo que hizo el negocio con un turno y que se le avisa al cliente. */
export interface EventoTurno {
  turnoId: string;
  tipo: 'CREADO' | 'MODIFICADO' | 'CANCELADO';
}

/** Paso extra dentro de la misma transacción del alta: si falla, no se crea el turno. */
export type AlCrearTurno = (
  em: EntityManager,
  turnoId: string,
) => Promise<void>;

/** De esos turnos, cuáles se cobran fuera de la agenda (ids). */
export type CobroAparte = (
  em: EntityManager,
  turnoIds: string[],
) => Promise<string[]>;

export type OyenteDeTurno = (evento: EventoTurno) => Promise<void>;

const MENSAJE_SIN_LUGAR: Record<MotivoSinLugar, string> = {
  OCUPADO: 'Ese horario ya está ocupado.',
  FUERA_DE_HORARIO: 'Ese horario está fuera del horario de atención.',
  CERRADO: 'El negocio está cerrado ese día.',
  AUSENTE: 'El profesional está ausente en ese horario.',
  SIN_PROFESIONAL: 'Ningún profesional realiza ese servicio.',
};

const TIPOS_AVISO = [
  TipoMensajeTurno.CONFIRMACION,
  TipoMensajeTurno.CAMBIO,
  TipoMensajeTurno.CANCELACION,
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NOTA = 500;

export function aVista(
  turno: Turno,
  pago?: Pago | null,
  avisoCliente: EstadoMensajeTurno | null = null,
  cobroAparte = false,
): TurnoVista {
  return {
    id: turno.id,
    fecha: turno.fecha,
    horaInicio: turno.horaInicio.slice(0, 5),
    horaFin: turno.horaFin.slice(0, 5),
    estado: turno.estado,
    canal: turno.canal,
    notaCliente: turno.notaCliente,
    nombreInformado: turno.nombreInformado,
    cliente: {
      id: turno.cliente.id,
      nombre: turno.cliente.nombre,
      telefono: turno.cliente.telefono,
    },
    servicio: {
      id: turno.servicio.id,
      nombre: turno.servicio.nombre,
      duracionMin: turno.servicio.duracionMin,
    },
    profesional: {
      id: turno.profesional.id,
      nombre: turno.profesional.nombreVisible,
    },
    pago: pago ? { metodo: pago.metodo, estado: pago.estado } : null,
    resultado: turno.resultado,
    notaCierre: turno.notaCierre,
    fechaCierre: turno.fechaCierre,
    avisoCliente,
    cobroAparte,
  };
}

function invalido(campos: ErrorCampo[]): BadRequestException {
  return new BadRequestException({
    message: 'Revisá los datos del turno',
    campos,
  });
}

function exigirValidos(errores: (ErrorCampo | null)[]): void {
  const campos = errores.filter((error) => error !== null);
  if (campos.length > 0) {
    throw invalido(campos);
  }
}

function validarServicioId(valor: unknown): ErrorCampo | null {
  return typeof valor === 'string' && UUID.test(valor)
    ? null
    : { campo: 'servicioId', mensaje: 'Elegí el servicio del turno' };
}

function validarProfesionalId(valor: unknown): ErrorCampo | null {
  return typeof valor === 'string' && UUID.test(valor)
    ? null
    : { campo: 'profesionalId', mensaje: 'Elegí un profesional válido' };
}

function validarNota(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  return typeof valor === 'string' && valor.length <= MAX_NOTA
    ? null
    : {
        campo: 'notaCliente',
        mensaje: `La nota no puede superar los ${MAX_NOTA} caracteres`,
      };
}

/** Cliente existente (clienteId) o creado en el momento (clienteNuevo, RF-91). */
type ClienteElegido =
  { id: string } | { nuevo: { nombre: string; telefono: string } };

function leerCliente(datos: DatosTurno): {
  cliente?: ClienteElegido;
  errores: ErrorCampo[];
} {
  const nuevo = datos.clienteNuevo;
  if (typeof nuevo === 'object' && nuevo !== null) {
    const { nombre, telefono } = nuevo as Record<string, unknown>;
    const errores: ErrorCampo[] = [];
    if (typeof nombre !== 'string' || nombre.trim() === '') {
      errores.push({
        campo: 'clienteNombre',
        mensaje: 'Ingresá el nombre del cliente',
      });
    }
    const normalizado = normalizarTelefono(telefono);
    if (!normalizado) {
      errores.push({ campo: 'telefono', mensaje: MENSAJE_TELEFONO_INVALIDO });
    }
    return errores.length > 0
      ? { errores }
      : {
          cliente: {
            nuevo: {
              nombre: (nombre as string).trim(),
              telefono: normalizado as string,
            },
          },
          errores,
        };
  }
  if (typeof datos.clienteId === 'string' && UUID.test(datos.clienteId)) {
    return { cliente: { id: datos.clienteId }, errores: [] };
  }
  return {
    errores: [{ campo: 'cliente', mensaje: 'Elegí el cliente del turno' }],
  };
}

function yaPaso(fecha: string, horaInicio: string): boolean {
  const ahora = ahoraEnUruguay();
  return (
    fecha < ahora.fecha || (fecha === ahora.fecha && horaInicio <= ahora.hora)
  );
}

function exigirFuturo(fecha: string, horaInicio: string): void {
  if (yaPaso(fecha, horaInicio)) {
    throw invalido([
      { campo: 'horaInicio', mensaje: 'Elegí una fecha y hora futuras' },
    ]);
  }
}

@Injectable()
export class TurnoService {
  private readonly logger = new Logger(TurnoService.name);
  private readonly oyentes: OyenteDeTurno[] = [];
  private readonly cobrosAparte: CobroAparte[] = [];

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Registra a quien quiere enterarse de lo que el negocio hace con los
   * turnos, por ejemplo los avisos al cliente. La agenda no depende de la
   * mensajería: la dependencia va de los avisos a la agenda.
   */
  alCambiarTurno(oyente: OyenteDeTurno): void {
    this.oyentes.push(oyente);
  }

  /**
   * Un módulo de rubro indica qué turnos se cobran por su lado. Así la agenda
   * no depende de los módulos (RNF-25).
   */
  registrarCobroAparte(consulta: CobroAparte): void {
    this.cobrosAparte.push(consulta);
  }

  async conCobroAparte(
    turnoIds: string[],
    em: EntityManager = this.dataSource.manager,
  ): Promise<Set<string>> {
    const aparte = new Set<string>();
    if (turnoIds.length > 0) {
      for (const consulta of this.cobrosAparte) {
        (await consulta(em, turnoIds)).forEach((id) => aparte.add(id));
      }
    }
    return aparte;
  }

  /** Después de guardar: un aviso que falla no deshace el cambio. */
  private async avisar(evento: EventoTurno): Promise<void> {
    for (const oyente of this.oyentes) {
      await oyente(evento).catch((error: unknown) =>
        this.logger.warn(
          `No se pudo avisar el cambio del turno: ${String(error)}`,
        ),
      );
    }
  }

  /** Último aviso al cliente de cada turno. */
  private async avisos(
    turnoIds: string[],
  ): Promise<Map<string, EstadoMensajeTurno>> {
    if (turnoIds.length === 0) return new Map();
    const mensajes = await this.dataSource.getRepository(MensajeTurno).find({
      where: { turnoId: In(turnoIds), tipo: In(TIPOS_AVISO) },
      order: { creadoEn: 'ASC' },
    });
    return new Map(mensajes.map((m) => [m.turnoId, m.estado]));
  }

  /** Quiénes atienden turnos; con `soloDe`, solo ese profesional (RF-105). */
  async profesionales(
    negocio: Negocio,
    soloDe?: string,
  ): Promise<ProfesionalesAgenda> {
    const profesionales = await this.dataSource
      .getRepository(Profesional)
      .find({
        where: {
          negocioId: negocio.id,
          atiende: true,
          ...(soloDe ? { id: soloDe } : {}),
        },
        relations: { servicios: true },
      });
    return {
      agendaPropia: soloDe !== undefined,
      profesionales: porIncorporacion(negocio, profesionales).map((p) => ({
        id: p.id,
        nombre: p.nombreVisible,
        servicioIds: p.todosLosServicios
          ? null
          : p.servicios.map((servicio) => servicio.id),
      })),
    };
  }

  /**
   * Agenda de un día, incluidos los cancelados: todas o la de un profesional
   * (RF-105).
   */
  async listar(
    negocioId: string,
    fecha: unknown,
    profesionalId?: string,
  ): Promise<TurnoVista[]> {
    exigirValidos([
      validarFecha(fecha),
      profesionalId === undefined ? null : validarProfesionalId(profesionalId),
    ]);
    const delDia = {
      negocioId,
      fecha: fecha as string,
      ...enLaAgendaDe(profesionalId),
    };
    const turnos = await this.dataSource.getRepository(Turno).find({
      // Las reservas en línea vencidas sin pagar no se muestran (no ocupan).
      where: [
        ...turnosQueOcupan(delDia),
        { ...delDia, estado: EstadoTurno.CANCELADO },
      ],
      relations: { cliente: true, servicio: true, profesional: true },
      order: { horaInicio: 'ASC' },
    });
    const pagos = turnos.length
      ? await this.dataSource
          .getRepository(Pago)
          .findBy({ turnoId: In(turnos.map((turno) => turno.id)) })
      : [];
    const porTurno = new Map(pagos.map((pago) => [pago.turnoId, pago]));
    const ids = turnos.map((turno) => turno.id);
    const avisos = await this.avisos(ids);
    const aparte = await this.conCobroAparte(ids);
    return turnos.map((turno) =>
      aVista(
        turno,
        porTurno.get(turno.id),
        avisos.get(turno.id) ?? null,
        aparte.has(turno.id),
      ),
    );
  }

  /**
   * Alta manual (CU 5, RF-24): el turno queda confirmado con el profesional
   * elegido o, sin elegir, con el que tenga menos turnos ese día. Con `soloDe`
   * (empleado que atiende), siempre queda a su nombre (CP-S6-86). Con
   * `alCrear`, un módulo de rubro completa el alta en la misma transacción.
   */
  async crear(
    negocio: Negocio,
    datos: DatosTurno,
    soloDe?: string,
    alCrear?: AlCrearTurno,
  ): Promise<TurnoVista> {
    const { cliente, errores } = leerCliente(datos);
    exigirValidos([
      ...errores,
      validarServicioId(datos.servicioId),
      validarFecha(datos.fecha),
      validarHora(datos.horaInicio),
      validarNota(datos.notaCliente),
      datos.profesionalId === undefined || datos.profesionalId === null
        ? null
        : validarProfesionalId(datos.profesionalId),
    ]);
    const elegido = (datos.profesionalId as string | undefined) ?? undefined;
    if (soloDe && elegido && elegido !== soloDe) {
      throw new ForbiddenException('Solo podés agendar turnos a tu nombre');
    }
    const fecha = datos.fecha as string;
    const horaInicio = datos.horaInicio as string;
    exigirFuturo(fecha, horaInicio);

    const id = await this.dataSource.transaction(async (em) => {
      const servicio = await this.servicioActivo(
        em,
        negocio.id,
        datos.servicioId as string,
      );
      let profesional: Profesional | undefined;
      const clienteId = await this.resolverCliente(
        em,
        negocio.id,
        cliente as ClienteElegido,
        async () => {
          await bloquearFechas(em, negocio.id, [fecha]);
          profesional = await this.exigirDisponible(
            em,
            negocio,
            servicio,
            await this.candidatos(em, negocio, servicio, soloDe ?? elegido),
            fecha,
            horaInicio,
          );
        },
      );

      const turno = await em.save(
        em.create(Turno, {
          negocioId: negocio.id,
          clienteId,
          servicioId: servicio.id,
          profesionalId: profesional!.id,
          fecha,
          horaInicio,
          horaFin: aHora(rangoDelTurno(horaInicio, servicio.duracionMin).fin),
          estado: EstadoTurno.CONFIRMADO,
          canal: Canal.MANUAL,
          notaCliente: textoOpcional(datos.notaCliente),
        }),
      );
      await alCrear?.(em, turno.id);
      return turno.id;
    });
    // RF-98: aviso al cliente del turno que le dio el negocio.
    await this.avisar({ turnoId: id, tipo: 'CREADO' });
    return this.vista(id);
  }

  /**
   * Edición de fecha, horario, servicio, profesional o nota (CU 6, RF-25). Un
   * `profesionalId` nulo lo pasa a cualquier otro que pueda (RF-107).
   */
  async actualizar(
    negocio: Negocio,
    turnoId: string,
    datos: DatosTurno,
    soloDe?: string,
  ): Promise<TurnoVista> {
    exigirValidos([
      'servicioId' in datos ? validarServicioId(datos.servicioId) : null,
      'fecha' in datos ? validarFecha(datos.fecha) : null,
      'horaInicio' in datos ? validarHora(datos.horaInicio) : null,
      'notaCliente' in datos ? validarNota(datos.notaCliente) : null,
      'profesionalId' in datos && datos.profesionalId !== null
        ? validarProfesionalId(datos.profesionalId)
        : null,
    ]);
    if (soloDe && 'profesionalId' in datos && datos.profesionalId !== soloDe) {
      throw new ForbiddenException(
        'No podés pasarle tus turnos a otra persona',
      );
    }

    const cambioParaElCliente = await this.dataSource.transaction(
      async (em) => {
        const turno = await this.turnoVigente(em, negocio.id, turnoId, soloDe);
        const fecha = (datos.fecha as string | undefined) ?? turno.fecha;
        const horaInicio =
          (datos.horaInicio as string | undefined) ??
          turno.horaInicio.slice(0, 5);
        const cambiaServicio =
          'servicioId' in datos && datos.servicioId !== turno.servicioId;
        const servicio = cambiaServicio
          ? await this.servicioActivo(
              em,
              negocio.id,
              datos.servicioId as string,
            )
          : await em.findOneByOrFail(Servicio, { id: turno.servicioId });
        const cambiaHorario =
          fecha !== turno.fecha || horaInicio !== turno.horaInicio.slice(0, 5);

        const cambiaProfesional =
          'profesionalId' in datos &&
          datos.profesionalId !== turno.profesionalId;
        const cambia = cambiaHorario || cambiaServicio || cambiaProfesional;

        if (cambiaHorario) {
          exigirFuturo(fecha, horaInicio);
        } else if (cambiaProfesional && yaPaso(fecha, horaInicio)) {
          throw new ConflictException(
            'El turno ya empezó: no se puede reasignar',
          );
        }
        if (cambia) {
          await bloquearFechas(em, negocio.id, [turno.fecha, fecha]);
          const profesional = await this.exigirDisponible(
            em,
            negocio,
            servicio,
            cambiaProfesional
              ? await this.destinos(
                  em,
                  negocio,
                  servicio,
                  turno,
                  datos.profesionalId as string | null,
                )
              : await this.quienAtiende(em, negocio, turno, servicio),
            fecha,
            horaInicio,
            turno.id,
          );
          turno.profesionalId = profesional.id;
        }

        turno.fecha = fecha;
        turno.horaInicio = horaInicio;
        turno.horaFin = aHora(
          rangoDelTurno(horaInicio, servicio.duracionMin).fin,
        );
        turno.servicioId = servicio.id;
        if ('notaCliente' in datos) {
          turno.notaCliente = textoOpcional(datos.notaCliente);
        }
        if (cambia) {
          turno.cambiadoPorNegocio = true;
        }
        await em.save(turno);
        return cambia;
      },
    );
    // RF-98: solo si cambió algo que le importa al cliente (CP-S5-74).
    if (cambioParaElCliente) {
      await this.avisar({ turnoId, tipo: 'MODIFICADO' });
    }
    return this.vista(turnoId);
  }

  /** Cancelación (CU 6, 2s; RF-26): libera el horario. */
  async cancelar(
    negocio: Negocio,
    turnoId: string,
    soloDe?: string,
  ): Promise<TurnoVista> {
    await this.dataSource.transaction(async (em) => {
      const turno = await this.turnoVigente(em, negocio.id, turnoId, soloDe);
      turno.estado = EstadoTurno.CANCELADO;
      await em.save(turno);
    });
    await this.avisar({ turnoId, tipo: 'CANCELADO' });
    return this.vista(turnoId);
  }

  /** Vista de un turno con su pago (también la usa el cierre). */
  async vista(id: string): Promise<TurnoVista> {
    const turno = await this.dataSource.getRepository(Turno).findOneOrFail({
      where: { id },
      relations: { cliente: true, servicio: true, profesional: true },
    });
    const pago = await this.dataSource
      .getRepository(Pago)
      .findOneBy({ turnoId: turno.id });
    const avisos = await this.avisos([turno.id]);
    const aparte = await this.conCobroAparte([turno.id]);
    return aVista(
      turno,
      pago,
      avisos.get(turno.id) ?? null,
      aparte.has(turno.id),
    );
  }

  /**
   * El turno debe ser del negocio (RNF-7, CP-S3-41), de su agenda si es un
   * empleado que atiende (CP-S6-85), y no estar cancelado.
   */
  private async turnoVigente(
    em: EntityManager,
    negocioId: string,
    turnoId: string,
    soloDe?: string,
  ): Promise<Turno> {
    const turno = await em.findOne(Turno, {
      where: { id: turnoId, negocioId, ...enLaAgendaDe(soloDe) },
      lock: { mode: 'pessimistic_write' },
    });
    if (!turno) {
      throw new NotFoundException('El turno no existe');
    }
    if (turno.estado === EstadoTurno.CANCELADO) {
      throw new ConflictException('El turno ya está cancelado');
    }
    // Un turno cerrado ya forma parte del historial: no se edita ni se cancela.
    if (turno.resultado !== null) {
      throw new ConflictException('El turno ya está cerrado');
    }
    return turno;
  }

  private async servicioActivo(
    em: EntityManager,
    negocioId: string,
    servicioId: string,
  ): Promise<Servicio> {
    const servicio = await em.findOneBy(Servicio, {
      id: servicioId,
      negocioId,
      activo: true,
    });
    if (!servicio) {
      throw invalido([
        { campo: 'servicioId', mensaje: 'El servicio elegido no existe' },
      ]);
    }
    return servicio;
  }

  /**
   * Devuelve el id del cliente. Si es nuevo, primero verifica la agenda y
   * después lo crea, en la misma transacción: si algo falla, no queda
   * ni el cliente ni el turno (CP-S3-56).
   */
  private async resolverCliente(
    em: EntityManager,
    negocioId: string,
    cliente: ClienteElegido,
    verificarAgenda: () => Promise<void>,
  ): Promise<string> {
    if ('id' in cliente) {
      const existente = await em.findOneBy(Cliente, {
        id: cliente.id,
        negocioId,
      });
      if (!existente) {
        throw invalido([
          { campo: 'cliente', mensaje: 'El cliente elegido no existe' },
        ]);
      }
      await verificarAgenda();
      return existente.id;
    }

    const yaExiste = invalido([
      {
        campo: 'telefono',
        mensaje: 'Ya hay un cliente con ese teléfono. Buscalo por teléfono.',
      },
    ]);
    if (
      await em.existsBy(Cliente, {
        negocioId,
        telefono: cliente.nuevo.telefono,
      })
    ) {
      throw yaExiste;
    }
    await verificarAgenda();
    try {
      const creado = await em.save(
        em.create(Cliente, { ...cliente.nuevo, negocioId }),
      );
      return creado.id;
    } catch (error) {
      // Otro alta con el mismo teléfono ganó la carrera (RF-89).
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        throw yaExiste;
      }
      throw error;
    }
  }

  /** Entre quiénes se asigna un turno nuevo: el elegido o todos los que pueden. */
  private async candidatos(
    em: EntityManager,
    negocio: Negocio,
    servicio: Servicio,
    profesionalId?: string,
  ): Promise<Profesional[]> {
    const posibles = await profesionalesDelServicio(em, negocio, servicio.id);
    if (!profesionalId) {
      return posibles;
    }
    const elegido = posibles.filter(({ id }) => id === profesionalId);
    if (elegido.length === 0) {
      throw invalido([
        {
          campo: 'profesionalId',
          mensaje: 'Ese profesional no atiende o no realiza el servicio',
        },
      ]);
    }
    return elegido;
  }

  /** A quiénes se puede reasignar: el elegido o cualquiera que no sea el actual. */
  private async destinos(
    em: EntityManager,
    negocio: Negocio,
    servicio: Servicio,
    turno: Turno,
    elegidoId: string | null,
  ): Promise<Profesional[]> {
    if (elegidoId) {
      return this.candidatos(em, negocio, servicio, elegidoId);
    }
    const otros = (await this.candidatos(em, negocio, servicio)).filter(
      ({ id }) => id !== turno.profesionalId,
    );
    if (otros.length === 0) {
      throw new ConflictException(
        'Ningún otro profesional realiza ese servicio',
      );
    }
    return otros;
  }

  /**
   * Al editar, el turno sigue con su profesional: debe seguir atendiendo y, si
   * cambia el servicio, realizar el nuevo (CU 6, 4b).
   */
  private async quienAtiende(
    em: EntityManager,
    negocio: Negocio,
    turno: Turno,
    servicio: Servicio,
  ): Promise<Profesional[]> {
    const profesional = await em.findOneByOrFail(Profesional, {
      id: turno.profesionalId,
    });
    if (!profesional.atiende) {
      throw new ConflictException(
        `${profesional.nombreVisible} ya no atiende turnos`,
      );
    }
    if (servicio.id !== turno.servicioId) {
      const posibles = await profesionalesDelServicio(em, negocio, servicio.id);
      if (!posibles.some(({ id }) => id === profesional.id)) {
        throw new ConflictException(
          `${profesional.nombreVisible} no realiza ese servicio`,
        );
      }
    }
    return [profesional];
  }

  /**
   * CU 5 (5a) y CU 6 (4a): devuelve quién atiende el turno entre los
   * profesionales dados o informa el conflicto y sugiere horarios.
   */
  private async exigirDisponible(
    em: EntityManager,
    negocio: Negocio,
    servicio: Servicio,
    profesionales: Profesional[],
    fecha: string,
    horaInicio: string,
    excluirId?: string,
  ): Promise<Profesional> {
    const agendas = await agendasDelDia(
      em,
      negocio,
      servicio,
      profesionales,
      fecha,
    );
    const resultado = asignarProfesional(
      agendas,
      fecha,
      rangoDelTurno(horaInicio, servicio.duracionMin),
      excluirId,
    );
    if ('profesional' in resultado) {
      const { profesional } = resultado;
      if (!(await sigueAtendiendo(em, profesional.id))) {
        throw new ConflictException(
          `${profesional.nombreVisible} ya no atiende turnos`,
        );
      }
      return profesional;
    }

    const ahora = ahoraEnUruguay();
    throw new ConflictException({
      message: MENSAJE_SIN_LUGAR[resultado.motivo],
      motivo: resultado.motivo,
      sugerencias: sugerirEntreAgendas(
        agendas,
        fecha,
        servicio.duracionMin,
        aMinutos(horaInicio),
        {
          excluirId,
          desde: fecha === ahora.fecha ? aMinutos(ahora.hora) + 1 : 0,
        },
      ),
    });
  }
}

function textoOpcional(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
}
