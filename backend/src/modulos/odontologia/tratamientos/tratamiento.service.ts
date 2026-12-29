import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';
import { enLaAgendaDe } from '../../../nucleo/agenda/agenda-profesionales';
import { turnosQueOcupan } from '../../../nucleo/agenda/vigencia';
import { EstadoTurno, ResultadoTurno } from '../../../nucleo/entities/enums';
import { Negocio } from '../../../nucleo/entities/negocio.entity';
import { Turno } from '../../../nucleo/entities/turno.entity';
import type { AccesoNegocio } from '../../../nucleo/negocios/negocio-acceso.guard';
import { esUuid } from '../../../nucleo/profesionales/profesional.validacion';
import {
  TurnoService,
  type DatosTurno,
  type TurnoVista,
} from '../../../nucleo/turnos/turno.service';
import { EstadoPresupuesto, type EstadoTratamiento } from '../entities/enums';
import { Presupuesto } from '../entities/presupuesto.entity';
import { SesionTratamiento } from '../entities/sesion-tratamiento.entity';
import { Tratamiento } from '../entities/tratamiento.entity';
import { exigirConsentimientoSalud } from '../pacientes/consentimiento-salud';
import { exigirPaciente, exigirValidos } from '../pacientes/paciente';
import { saldoDelTratamiento } from '../presupuestos/saldo';
import { bloquearTratamiento } from './bloquear-tratamiento';
import {
  calcularAvance,
  evaluarEstado,
  ocupaSesion,
  textoAvance,
} from './avance';
import {
  validarCancelado,
  validarNombre,
  validarSesiones,
} from './tratamiento.validacion';

export type DatosTratamiento = Record<string, unknown>;

export interface TratamientoResumen {
  id: string;
  nombre: string;
  estado: EstadoTratamiento;
  sesionesPlanificadas: number;
  sesionesRealizadas: number;
  /** "sesión 2 de 4" (RF-60). */
  avance: string;
  paciente: { id: string; nombre: string };
}

export interface SesionVista {
  turnoId: string;
  fecha: string;
  horaInicio: string;
  servicio: string;
  profesional: string;
  estado: EstadoTurno;
  resultado: ResultadoTurno | null;
}

export interface TratamientoVista extends TratamientoResumen {
  /** Del turno más antiguo al más próximo, incluidos los cancelados. */
  sesiones: SesionVista[];
  /** Cuántos turnos más se pueden vincular. */
  sesionesPorAgendar: number;
}

const DATOS_INVALIDOS = 'Revisá los datos del tratamiento';
const RELACIONES_TURNO = { servicio: true, profesional: true };

function aResumen(tratamiento: Tratamiento): TratamientoResumen {
  const avance = calcularAvance(
    tratamiento.sesiones.map((sesion) => sesion.turno),
    tratamiento.sesionesPlanificadas,
  );
  return {
    id: tratamiento.id,
    nombre: tratamiento.nombre,
    estado: evaluarEstado(
      tratamiento.cancelado,
      avance,
      saldoDelTratamiento(tratamiento.presupuesto),
    ),
    sesionesPlanificadas: avance.planificadas,
    sesionesRealizadas: avance.realizadas,
    avance: textoAvance(avance),
    paciente: {
      id: tratamiento.cliente.id,
      nombre: tratamiento.cliente.nombre,
    },
  };
}

function aSesion(turno: Turno): SesionVista {
  return {
    turnoId: turno.id,
    fecha: turno.fecha,
    horaInicio: turno.horaInicio.slice(0, 5),
    servicio: turno.servicio.nombre,
    profesional: turno.profesional.nombreVisible,
    estado: turno.estado,
    resultado: turno.resultado,
  };
}

const ordenDe = (turno: Turno) => `${turno.fecha} ${turno.horaInicio}`;

/** Tratamientos y los turnos vinculados como sesiones (CU 14, RF-58 a RF-60). */
@Injectable()
export class TratamientoService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly turnos: TurnoService,
  ) {}

  /** Todos los del negocio o los de un paciente, del más reciente al más antiguo. */
  async listar(
    negocioId: string,
    clienteId?: string,
  ): Promise<TratamientoResumen[]> {
    const tratamientos = await this.dataSource.getRepository(Tratamiento).find({
      where: {
        cliente: { negocioId, ...(clienteId ? { id: clienteId } : {}) },
      },
      relations: {
        cliente: true,
        sesiones: { turno: true },
        presupuesto: { pagos: true },
      },
      order: { creadoEn: 'DESC' },
    });
    return tratamientos.map(aResumen);
  }

  async obtener(negocioId: string, id: string): Promise<TratamientoVista> {
    const tratamiento = await this.dataSource
      .getRepository(Tratamiento)
      .findOne({
        where: { id, cliente: { negocioId } },
        relations: {
          cliente: true,
          sesiones: { turno: RELACIONES_TURNO },
          presupuesto: { pagos: true },
        },
      });
    if (!tratamiento) {
      throw new NotFoundException('El tratamiento no existe');
    }
    const turnos = tratamiento.sesiones.map((sesion) => sesion.turno);
    const ocupadas = turnos.filter(ocupaSesion).length;
    const rechazado =
      tratamiento.presupuesto?.estado === EstadoPresupuesto.RECHAZADO;
    return {
      ...aResumen(tratamiento),
      sesiones: turnos
        .sort((a, b) => ordenDe(a).localeCompare(ordenDe(b)))
        .map(aSesion),
      sesionesPorAgendar:
        tratamiento.cancelado || rechazado
          ? 0
          : Math.max(tratamiento.sesionesPlanificadas - ocupadas, 0),
    };
  }

  /** CU 14, paso 5 (RF-58). */
  async crear(
    negocioId: string,
    clienteId: string,
    datos: DatosTratamiento,
  ): Promise<TratamientoVista> {
    exigirValidos(DATOS_INVALIDOS, [
      validarNombre(datos.nombre),
      validarSesiones(datos.sesionesPlanificadas),
    ]);
    const em = this.dataSource.manager;
    await exigirPaciente(em, negocioId, clienteId);
    await exigirConsentimientoSalud(em, clienteId);
    const { id } = await em.save(
      em.create(Tratamiento, {
        clienteId,
        nombre: (datos.nombre as string).trim(),
        sesionesPlanificadas: datos.sesionesPlanificadas as number,
      }),
    );
    return this.obtener(negocioId, id);
  }

  /** Corrige el nombre o las sesiones planificadas, lo cancela o lo retoma. */
  async actualizar(
    negocioId: string,
    id: string,
    datos: DatosTratamiento,
  ): Promise<TratamientoVista> {
    exigirValidos(DATOS_INVALIDOS, [
      'nombre' in datos ? validarNombre(datos.nombre) : null,
      'sesionesPlanificadas' in datos
        ? validarSesiones(datos.sesionesPlanificadas)
        : null,
      'cancelado' in datos ? validarCancelado(datos.cancelado) : null,
    ]);
    await this.dataSource.transaction(async (em) => {
      const tratamiento = await bloquearTratamiento(em, negocioId, id);
      if ('nombre' in datos) {
        tratamiento.nombre = (datos.nombre as string).trim();
      }
      if ('sesionesPlanificadas' in datos) {
        const cantidad = datos.sesionesPlanificadas as number;
        const ocupadas = await this.sesionesOcupadas(em, id);
        exigirValidos(DATOS_INVALIDOS, [
          cantidad < ocupadas
            ? {
                campo: 'sesionesPlanificadas',
                mensaje: `El tratamiento ya tiene ${ocupadas} turnos vinculados`,
              }
            : null,
        ]);
        tratamiento.sesionesPlanificadas = cantidad;
      }
      if ('cancelado' in datos) {
        tratamiento.cancelado = datos.cancelado as boolean;
      }
      await em.save(tratamiento);
    });
    return this.obtener(negocioId, id);
  }

  /** Turnos del paciente que se pueden vincular (CU 14, paso 6). */
  async turnosDisponibles(
    negocioId: string,
    id: string,
    acceso: AccesoNegocio,
  ): Promise<SesionVista[]> {
    const { paciente } = await this.obtener(negocioId, id);
    const em = this.dataSource.manager;
    const turnos = await em.find(Turno, {
      where: turnosQueOcupan({
        negocioId,
        clienteId: paciente.id,
        ...enLaAgendaDe(acceso.agendaPropia),
      }),
      relations: RELACIONES_TURNO,
      order: { fecha: 'DESC', horaInicio: 'DESC' },
    });
    const vinculados = new Set(
      turnos.length === 0
        ? []
        : (
            await em.findBy(SesionTratamiento, {
              turnoId: In(turnos.map((turno) => turno.id)),
            })
          ).map((sesion) => sesion.turnoId),
    );
    return turnos
      .filter((turno) => ocupaSesion(turno) && !vinculados.has(turno.id))
      .map(aSesion);
  }

  /** Vincula un turno existente del paciente (RF-59). */
  async vincular(
    negocioId: string,
    id: string,
    turnoId: unknown,
    acceso: AccesoNegocio,
  ): Promise<TratamientoVista> {
    exigirValidos(DATOS_INVALIDOS, [
      esUuid(turnoId)
        ? null
        : { campo: 'turnoId', mensaje: 'Elegí el turno a vincular' },
    ]);
    await this.dataSource.transaction(async (em) => {
      const tratamiento = await bloquearTratamiento(em, negocioId, id);
      const turno = await em.findOne(Turno, {
        where: {
          id: turnoId as string,
          negocioId,
          ...enLaAgendaDe(acceso.agendaPropia),
        },
        lock: { mode: 'pessimistic_read' },
      });
      if (!turno) {
        throw new NotFoundException('El turno no existe');
      }
      if (turno.clienteId !== tratamiento.clienteId) {
        throw new ConflictException(
          'El turno no pertenece al paciente del tratamiento',
        );
      }
      if (!ocupaSesion(turno)) {
        throw new ConflictException(
          turno.estado === EstadoTurno.CANCELADO
            ? 'El turno está cancelado'
            : 'El paciente no asistió a ese turno',
        );
      }
      await this.agregarSesion(em, tratamiento, turno.id);
    });
    return this.obtener(negocioId, id);
  }

  /**
   * Agenda un turno nuevo desde el tratamiento, con las reglas de la agenda, y
   * lo vincula en la misma transacción (CP-S6-16). Dar turnos requiere, además,
   * el permiso de agenda.
   */
  async agendar(
    negocio: Negocio,
    id: string,
    datos: DatosTurno,
    acceso: AccesoNegocio,
  ): Promise<TurnoVista> {
    if (!acceso.paneles.includes('agenda')) {
      throw new ForbiddenException('No tenés permiso para agendar turnos');
    }
    const { paciente } = await this.obtener(negocio.id, id);
    return this.turnos.crear(
      negocio,
      { ...datos, clienteId: paciente.id, clienteNuevo: undefined },
      acceso.agendaPropia,
      async (em, turnoId) => {
        const tratamiento = await bloquearTratamiento(em, negocio.id, id);
        await this.agregarSesion(em, tratamiento, turnoId);
      },
    );
  }

  /** Quita un turno vinculado por error; el turno no cambia. */
  async desvincular(
    negocioId: string,
    id: string,
    turnoId: string,
    acceso: AccesoNegocio,
  ): Promise<TratamientoVista> {
    await this.dataSource.transaction(async (em) => {
      await bloquearTratamiento(em, negocioId, id);
      const sesion = await em.findOneBy(SesionTratamiento, {
        turnoId,
        tratamientoId: id,
        turno: enLaAgendaDe(acceso.agendaPropia),
      });
      if (!sesion) {
        throw new NotFoundException('El turno no está en el tratamiento');
      }
      await em.delete(SesionTratamiento, { turnoId });
    });
    return this.obtener(negocioId, id);
  }

  private async sesionesOcupadas(
    em: EntityManager,
    tratamientoId: string,
  ): Promise<number> {
    const sesiones = await em.find(SesionTratamiento, {
      where: { tratamientoId },
      relations: { turno: true },
    });
    return sesiones.filter((sesion) => ocupaSesion(sesion.turno)).length;
  }

  private async agregarSesion(
    em: EntityManager,
    tratamiento: Tratamiento,
    turnoId: string,
  ): Promise<void> {
    if (tratamiento.cancelado) {
      throw new ConflictException('El tratamiento está cancelado');
    }
    // Proceso del tratamiento: rechazado, queda sin sesiones agendadas.
    if (
      await em.existsBy(Presupuesto, {
        tratamientoId: tratamiento.id,
        estado: EstadoPresupuesto.RECHAZADO,
      })
    ) {
      throw new ConflictException(
        'El presupuesto está rechazado: no se agregan sesiones',
      );
    }
    const actual = await em.findOne(SesionTratamiento, {
      where: { turnoId },
      relations: { tratamiento: true },
    });
    if (actual) {
      throw new ConflictException(
        `El turno ya está vinculado al tratamiento «${actual.tratamiento.nombre}»`,
      );
    }
    if (
      (await this.sesionesOcupadas(em, tratamiento.id)) >=
      tratamiento.sesionesPlanificadas
    ) {
      throw new ConflictException(
        'El tratamiento ya tiene todas sus sesiones. Aumentá las planificadas para agregar otra.',
      );
    }
    try {
      await em.insert(SesionTratamiento, {
        turnoId,
        tratamientoId: tratamiento.id,
      });
    } catch (error) {
      // Otra vinculación del mismo turno ganó la carrera (CU 14, 4a).
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        throw new ConflictException(
          'El turno ya está vinculado a otro tratamiento',
        );
      }
      throw error;
    }
  }
}
