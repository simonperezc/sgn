import { FindOptionsWhere, IsNull, Raw } from 'typeorm';
import { EstadoTurno } from '../entities/enums';
import { Turno } from '../entities/turno.entity';

/**
 * Turnos que ocupan la agenda: los confirmados y los pendientes de pago cuya
 * retención no venció. Una reserva en línea abandonada deja de ocupar el
 * horario al vencer, sin tarea programada. Se compara con el reloj de la base.
 * Un pendiente sin retención (cargado antes de este cambio) sigue ocupando.
 */
export function turnosQueOcupan(
  base: FindOptionsWhere<Turno>,
): FindOptionsWhere<Turno>[] {
  return [
    { ...base, estado: EstadoTurno.CONFIRMADO },
    ...pendientesVigentes(base),
  ];
}

/** Reservas pendientes de pago que todavía retienen su horario. */
export function pendientesVigentes(
  base: FindOptionsWhere<Turno>,
): FindOptionsWhere<Turno>[] {
  return [
    { ...base, estado: EstadoTurno.PENDIENTE_PAGO, retenidoHasta: IsNull() },
    {
      ...base,
      estado: EstadoTurno.PENDIENTE_PAGO,
      retenidoHasta: Raw((columna) => `${columna} > now()`),
    },
  ];
}
