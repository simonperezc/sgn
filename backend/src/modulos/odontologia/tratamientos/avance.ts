import { EstadoTurno, ResultadoTurno } from '../../../nucleo/entities/enums';
import type { Turno } from '../../../nucleo/entities/turno.entity';
import { EstadoTratamiento } from '../entities/enums';

type TurnoDeSesion = Pick<Turno, 'estado' | 'resultado'>;

export interface Avance {
  realizadas: number;
  planificadas: number;
}

/** RF-60: solo cuentan los turnos cerrados como realizados (CP-S6-24). */
export function calcularAvance(
  turnos: TurnoDeSesion[],
  planificadas: number,
): Avance {
  return {
    realizadas: turnos.filter(
      (turno) =>
        turno.estado !== EstadoTurno.CANCELADO &&
        turno.resultado === ResultadoTurno.REALIZADO,
    ).length,
    planificadas,
  };
}

/** "sesión 2 de 4"; sin sesiones realizadas, "0 de 4". */
export function textoAvance({ realizadas, planificadas }: Avance): string {
  const avance = `${realizadas} de ${planificadas}`;
  return realizadas > 0 ? `sesión ${avance}` : avance;
}

/**
 * Turnos que ocupan una de las sesiones planificadas: los realizados y los
 * que están por hacerse. Un cancelado o un "no asistió" dejan lugar a otro.
 */
export function ocupaSesion(turno: TurnoDeSesion): boolean {
  return (
    turno.estado !== EstadoTurno.CANCELADO &&
    turno.resultado !== ResultadoTurno.NO_ASISTIO
  );
}

/** Finaliza con todas las sesiones realizadas y sin saldo pendiente. */
export function evaluarEstado(
  cancelado: boolean,
  { realizadas, planificadas }: Avance,
  saldoEnCentesimos: number,
): EstadoTratamiento {
  if (cancelado) {
    return EstadoTratamiento.CANCELADO;
  }
  return realizadas >= planificadas && saldoEnCentesimos <= 0
    ? EstadoTratamiento.FINALIZADO
    : EstadoTratamiento.EN_CURSO;
}
