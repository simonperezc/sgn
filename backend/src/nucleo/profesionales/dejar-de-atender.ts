import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { MoreThanOrEqual } from 'typeorm';
import { ahoraEnUruguay } from '../agenda/disponibilidad';
import { turnosQueOcupan } from '../agenda/vigencia';
import { Profesional } from '../entities/profesional.entity';
import { Turno } from '../entities/turno.entity';

/** Turnos que todavía no empezaron: confirmados o con un pago en curso. */
export async function turnosFuturosDe(
  em: EntityManager,
  negocioId: string,
  profesionalId: string,
): Promise<Turno[]> {
  const ahora = ahoraEnUruguay();
  const turnos = await em.find(Turno, {
    where: turnosQueOcupan({
      negocioId,
      profesionalId,
      fecha: MoreThanOrEqual(ahora.fecha),
    }),
    relations: { cliente: true, servicio: true, profesional: true },
    order: { fecha: 'ASC', horaInicio: 'ASC' },
  });
  return turnos.filter(
    (turno) =>
      turno.resultado === null &&
      (turno.fecha > ahora.fecha || turno.horaInicio.slice(0, 5) > ahora.hora),
  );
}

/**
 * Un profesional con turnos futuros no se puede dar de baja ni desmarcar
 * (RF-107, CP-S6-99): primero hay que reasignarlos o cancelarlos. Traba su
 * registro, así una reserva simultánea espera a que termine.
 */
export async function exigirSinTurnosFuturos(
  em: EntityManager,
  profesional: Pick<Profesional, 'id' | 'negocioId' | 'nombreVisible'>,
): Promise<void> {
  await em.findOne(Profesional, {
    where: { id: profesional.id },
    lock: { mode: 'pessimistic_write' },
  });
  const turnos = await turnosFuturosDe(
    em,
    profesional.negocioId,
    profesional.id,
  );
  if (turnos.length > 0) {
    const cantidad =
      turnos.length === 1
        ? '1 turno futuro'
        : `${turnos.length} turnos futuros`;
    throw new ConflictException({
      message: `${profesional.nombreVisible} tiene ${cantidad}. Reasignalos o cancelalos antes de seguir.`,
      motivo: 'TURNOS_FUTUROS',
      profesionalId: profesional.id,
      turnos: turnos.map((turno) => ({
        id: turno.id,
        fecha: turno.fecha,
        horaInicio: turno.horaInicio.slice(0, 5),
        cliente: turno.cliente.nombre,
      })),
    });
  }
}
