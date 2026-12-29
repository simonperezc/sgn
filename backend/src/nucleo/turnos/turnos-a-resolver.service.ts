import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, MoreThanOrEqual } from 'typeorm';
import { enLaAgendaDe } from '../agenda/agenda-profesionales';
import { bloqueosEntre, bloqueoDelTurno } from '../agenda/bloqueos';
import { ahoraEnUruguay } from '../agenda/disponibilidad';
import { EstadoTurno } from '../entities/enums';
import { Negocio } from '../entities/negocio.entity';
import { Pago } from '../entities/pago.entity';
import { Turno } from '../entities/turno.entity';
import { turnosFuturosDe } from '../profesionales/dejar-de-atender';
import { esUuid } from '../profesionales/profesional.validacion';
import { aVista, TurnoService, type TurnoVista } from './turno.service';

/** Turno que quedó dentro de un cierre o una ausencia. */
export interface TurnoAResolver extends TurnoVista {
  /** BAJA: turnos futuros de un profesional que va a dejar de atender. */
  motivo: 'CIERRE' | 'AUSENCIA' | 'BAJA';
}

/** Resultado de una acción sobre varios turnos. */
export interface ResultadoMasivo {
  resueltos: string[];
  /** Los que no se pudieron, con el motivo: siguen en la lista. */
  sinResolver: { id: string; motivo: string }[];
}

/**
 * Turnos afectados por cierres y ausencias (CU 25, pasos 3 a 6). Se calculan
 * al consultar: incluyen los que se confirman después (un pago en curso) y
 * dejan de figurar al moverlos, cancelarlos o quitar el bloqueo.
 */
@Injectable()
export class TurnosAResolverService {
  private readonly logger = new Logger(TurnosAResolverService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly turnos: TurnoService,
  ) {}

  /**
   * Afectados por cierres y ausencias o, con `bajaDe`, todos los turnos futuros
   * de ese profesional, para poder darlo de baja (RF-107).
   */
  async listar(
    negocio: Negocio,
    soloDe?: string,
    bajaDe?: unknown,
  ): Promise<TurnoAResolver[]> {
    if (bajaDe !== undefined) {
      if (soloDe) {
        throw new ForbiddenException('Solo podés ver tu agenda');
      }
      if (!esUuid(bajaDe)) {
        throw new BadRequestException('Elegí un profesional válido');
      }
      const suyos = await turnosFuturosDe(
        this.dataSource.manager,
        negocio.id,
        bajaDe,
      );
      return this.conPago(
        suyos.map((turno) => ({ turno, motivo: 'BAJA' as const })),
      );
    }

    const ahora = ahoraEnUruguay();
    const bloqueos = await bloqueosEntre(
      this.dataSource.manager,
      negocio.id,
      ahora.fecha,
    );
    if (bloqueos.cierres.length + bloqueos.ausencias.length === 0) {
      return [];
    }
    const futuros = await this.dataSource.getRepository(Turno).find({
      where: {
        negocioId: negocio.id,
        ...enLaAgendaDe(soloDe),
        estado: EstadoTurno.CONFIRMADO,
        resultado: IsNull(),
        fecha: MoreThanOrEqual(ahora.fecha),
      },
      relations: { cliente: true, servicio: true, profesional: true },
      order: { fecha: 'ASC', horaInicio: 'ASC' },
    });
    const afectados = futuros
      .filter(
        (turno) =>
          turno.fecha > ahora.fecha ||
          turno.horaInicio.slice(0, 5) > ahora.hora,
      )
      .map((turno) => ({ turno, motivo: bloqueoDelTurno(bloqueos, turno) }))
      .filter(
        (
          afectado,
        ): afectado is { turno: Turno; motivo: 'CIERRE' | 'AUSENCIA' } =>
          afectado.motivo !== null,
      );
    return this.conPago(afectados);
  }

  private async conPago(
    afectados: { turno: Turno; motivo: TurnoAResolver['motivo'] }[],
  ): Promise<TurnoAResolver[]> {
    const pagos = afectados.length
      ? await this.dataSource
          .getRepository(Pago)
          .findBy({ turnoId: In(afectados.map(({ turno }) => turno.id)) })
      : [];
    const porTurno = new Map(pagos.map((pago) => [pago.turnoId, pago]));
    return afectados.map(({ turno, motivo }) => ({
      ...aVista(turno, porTurno.get(turno.id)),
      motivo,
    }));
  }

  /**
   * Cancela los turnos indicados (los que el usuario vio en la lista), cada uno
   * con su aviso al cliente (CP-S6-94). Solo acepta turnos afectados.
   */
  async cancelar(
    negocio: Negocio,
    turnoIds: unknown,
    soloDe?: string,
    bajaDe?: unknown,
  ): Promise<ResultadoMasivo> {
    const ids = this.leerIds(turnoIds);
    const afectados = new Set(
      (await this.listar(negocio, soloDe, bajaDe)).map((turno) => turno.id),
    );
    return this.porCada(ids, async (id) => {
      if (!afectados.has(id)) {
        throw new BadRequestException('El turno ya no está afectado');
      }
      await this.turnos.cancelar(negocio, id, soloDe);
    });
  }

  /**
   * Pasa los turnos a un profesional o, con nulo, a cualquiera que pueda, cada
   * uno con su aviso. Los que no entran siguen en la lista (CP-S6-101).
   */
  async reasignar(
    negocio: Negocio,
    turnoIds: unknown,
    profesionalId: unknown,
    soloDe?: string,
  ): Promise<ResultadoMasivo> {
    if (soloDe) {
      throw new ForbiddenException(
        'No podés pasarle tus turnos a otra persona',
      );
    }
    const ids = this.leerIds(turnoIds);
    if (profesionalId !== null && !esUuid(profesionalId)) {
      throw new BadRequestException('Elegí a quién reasignar los turnos');
    }
    return this.porCada(ids, async (id) => {
      await this.turnos.actualizar(negocio, id, { profesionalId });
    });
  }

  private leerIds(valor: unknown): string[] {
    if (!Array.isArray(valor) || valor.length === 0 || !valor.every(esUuid)) {
      throw new BadRequestException('Elegí al menos un turno');
    }
    return [...new Set<string>(valor)];
  }

  /** Uno por uno: si uno falla, los demás se resuelven igual. */
  private async porCada(
    ids: string[],
    accion: (id: string) => Promise<void>,
  ): Promise<ResultadoMasivo> {
    const resultado: ResultadoMasivo = { resueltos: [], sinResolver: [] };
    for (const id of ids) {
      try {
        await accion(id);
        resultado.resueltos.push(id);
      } catch (error) {
        if (!(error instanceof HttpException)) {
          this.logger.error(`No se pudo resolver un turno: ${String(error)}`);
        }
        resultado.sinResolver.push({
          id,
          motivo:
            error instanceof HttpException
              ? mensajeDe(error)
              : 'No se pudo completar. Probá de nuevo.',
        });
      }
    }
    return resultado;
  }
}

/** Si es un error de validación, el mensaje del campo dice más que el general. */
function mensajeDe(error: HttpException): string {
  const cuerpo = error.getResponse() as { campos?: { mensaje: string }[] };
  return cuerpo.campos?.[0]?.mensaje ?? error.message;
}
