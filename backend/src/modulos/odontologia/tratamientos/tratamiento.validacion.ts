import type { ErrorCampo } from '../../../nucleo/negocios/negocio.validacion';

const MAX_NOMBRE = 100;
const MAX_SESIONES = 200;

export function validarNombre(valor: unknown): ErrorCampo | null {
  if (typeof valor !== 'string' || valor.trim() === '') {
    return { campo: 'nombre', mensaje: 'Ingresá el nombre del tratamiento' };
  }
  return valor.trim().length > MAX_NOMBRE
    ? {
        campo: 'nombre',
        mensaje: `El nombre no puede superar los ${MAX_NOMBRE} caracteres`,
      }
    : null;
}

/** Entero, mínimo 1 (CP-S6-12 y 13). */
export function validarSesiones(valor: unknown): ErrorCampo | null {
  return Number.isInteger(valor) &&
    (valor as number) >= 1 &&
    (valor as number) <= MAX_SESIONES
    ? null
    : {
        campo: 'sesionesPlanificadas',
        mensaje: `Ingresá una cantidad de sesiones entre 1 y ${MAX_SESIONES}`,
      };
}

export function validarCancelado(valor: unknown): ErrorCampo | null {
  return typeof valor === 'boolean'
    ? null
    : { campo: 'cancelado', mensaje: 'Indicá si el tratamiento se cancela' };
}
