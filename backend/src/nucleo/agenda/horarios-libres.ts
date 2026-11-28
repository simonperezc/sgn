import { aHora, aMinutos, diaDeLaSemana } from './disponibilidad';
import type { HorarioDisponible } from '../negocios/negocio.validacion';
import { motivoNoDisponible, Ocupado } from '../turnos/turno.validacion';

/**
 * Horarios libres para reservar un servicio en una fecha (RF-29, flujograma de
 * validación de horario). Se ofrecen en pasos de la duración del servicio desde
 * el inicio de cada franja (CP-S4-06) y, además, justo cuando termina cada turno
 * existente, para no dejar huecos. `desde` (minutos) evita ofrecer horas pasadas.
 */
export function horariosLibres(
  horario: HorarioDisponible,
  fecha: string,
  duracionMin: number,
  ocupados: Ocupado[],
  desde = 0,
): string[] {
  const candidatos = new Set<number>();
  for (const franja of horario[diaDeLaSemana(fecha)] ?? []) {
    const inicioFranja = aMinutos(franja.inicio);
    const finFranja = aMinutos(franja.fin);
    for (
      let inicio = inicioFranja;
      inicio + duracionMin <= finFranja;
      inicio += duracionMin
    ) {
      candidatos.add(inicio);
    }
    for (const ocupado of ocupados) {
      if (ocupado.fin >= inicioFranja && ocupado.fin < finFranja) {
        candidatos.add(ocupado.fin);
      }
    }
  }

  return [...candidatos]
    .filter(
      (inicio) =>
        inicio >= desde &&
        motivoNoDisponible(
          horario,
          fecha,
          { inicio, fin: inicio + duracionMin },
          ocupados,
        ) === null,
    )
    .sort((a, b) => a - b)
    .map(aHora);
}
