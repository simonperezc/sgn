import type { ErrorCampo } from '../negocios/negocio.validacion';
import { validarFecha, validarHora } from '../turnos/turno.validacion';

const MAX_DESCRIPCION = 100;
const MAX_DIAS = 366;

/** Período de un cierre o una ausencia: no puede haber terminado (CP-S6-92). */
export function validarPeriodo(
  desde: unknown,
  hasta: unknown,
  hoy: string,
): ErrorCampo | null {
  if (validarFecha(desde)) {
    return { campo: 'desde', mensaje: 'Elegí el primer día' };
  }
  if (validarFecha(hasta)) {
    return { campo: 'hasta', mensaje: 'Elegí el último día' };
  }
  const [inicio, fin] = [desde as string, hasta as string];
  if (fin < inicio) {
    return {
      campo: 'hasta',
      mensaje: 'El último día no puede ser anterior al primero',
    };
  }
  if (fin < hoy) {
    return { campo: 'hasta', mensaje: 'Ese período ya pasó' };
  }
  const dias = (Date.parse(fin) - Date.parse(inicio)) / 86_400_000 + 1;
  return dias > MAX_DIAS
    ? { campo: 'hasta', mensaje: 'El período no puede superar un año' }
    : null;
}

export function validarDescripcion(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  return typeof valor === 'string' && valor.length <= MAX_DESCRIPCION
    ? null
    : {
        campo: 'descripcion',
        mensaje: `La descripción no puede superar los ${MAX_DESCRIPCION} caracteres`,
      };
}

/** Franja de una ausencia: las dos horas, en orden y en un único día. */
export function validarFranjaAusencia(
  desde: unknown,
  hasta: unknown,
  horaInicio: unknown,
  horaFin: unknown,
): ErrorCampo | null {
  const vacia = (valor: unknown) => valor === undefined || valor === null;
  if (vacia(horaInicio) && vacia(horaFin)) {
    return null;
  }
  if (validarHora(horaInicio) || validarHora(horaFin)) {
    return { campo: 'horaInicio', mensaje: 'Completá las dos horas' };
  }
  if ((horaFin as string) <= (horaInicio as string)) {
    return {
      campo: 'horaFin',
      mensaje: 'La hora de fin debe ser posterior a la de inicio',
    };
  }
  return desde === hasta
    ? null
    : {
        campo: 'horaInicio',
        mensaje: 'Una ausencia por horas tiene que ser de un solo día',
      };
}
