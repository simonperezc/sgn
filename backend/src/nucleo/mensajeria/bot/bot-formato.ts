import {
  ahoraEnUruguay,
  aMinutos,
  diaDeLaSemana,
} from '../../agenda/disponibilidad';

const DIA_CORTO: Record<string, string> = {
  lunes: 'lun',
  martes: 'mar',
  miercoles: 'mié',
  jueves: 'jue',
  viernes: 'vie',
  sabado: 'sáb',
  domingo: 'dom',
};

const DIA_LARGO: Record<string, string> = {
  lunes: 'lunes',
  martes: 'martes',
  miercoles: 'miércoles',
  jueves: 'jueves',
  viernes: 'viernes',
  sabado: 'sábado',
  domingo: 'domingo',
};

function diaMes(fecha: string): string {
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** "lun 15/12" para los botones. */
export function fechaCorta(fecha: string): string {
  return `${DIA_CORTO[diaDeLaSemana(fecha)]} ${diaMes(fecha)}`;
}

/** "lunes 15/12" para los mensajes. */
export function fechaLarga(fecha: string): string {
  return `${DIA_LARGO[diaDeLaSemana(fecha)]} ${diaMes(fecha)}`;
}

/**
 * Minutos que faltan para el inicio de un turno, con la hora de Uruguay
 * (RF-35). Negativo si ya empezó.
 */
export function minutosHasta(
  fecha: string,
  hora: string,
  ahora = ahoraEnUruguay(),
): number {
  const dias =
    (Date.parse(`${fecha}T00:00:00Z`) -
      Date.parse(`${ahora.fecha}T00:00:00Z`)) /
    86_400_000;
  return dias * 1440 + aMinutos(hora.slice(0, 5)) - aMinutos(ahora.hora);
}

/** RF-35: el cliente puede cancelar hasta 23 horas antes del turno. */
export const HORAS_LIMITE_CANCELACION = 23;

/**
 * CP-S5-60 a 63: se permite si faltan 23 horas o más; se rechaza con menos
 * o si el turno ya empezó.
 */
export function cancelacionPermitida(
  fecha: string,
  hora: string,
  ahora = ahoraEnUruguay(),
): boolean {
  return minutosHasta(fecha, hora, ahora) >= HORAS_LIMITE_CANCELACION * 60;
}
