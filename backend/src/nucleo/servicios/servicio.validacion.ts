import type { ErrorCampo } from '../negocios/negocio.validacion';

const MAX_NOMBRE = 120;
const MAX_DURACION = 24 * 60;

export function validarNombreServicio(valor: unknown): ErrorCampo | null {
  if (typeof valor !== 'string' || valor.trim() === '') {
    return { campo: 'nombre', mensaje: 'Ingresá el nombre del servicio' };
  }
  if (valor.trim().length > MAX_NOMBRE) {
    return {
      campo: 'nombre',
      mensaje: `El nombre no puede superar los ${MAX_NOMBRE} caracteres`,
    };
  }
  return null;
}

/** Tope de numeric(12,2). */
const MAX_PRECIO = 9_999_999_999.99;

/**
 * Precio opcional en pesos uruguayos (vacío = sin precio). Hace falta para
 * cobrar en línea (CU 8, CP-S4-29). Mayor a 0 y con hasta 2 decimales.
 */
export function validarPrecio(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null || valor === '') {
    return null;
  }
  if (
    typeof valor !== 'number' ||
    !Number.isFinite(valor) ||
    valor <= 0 ||
    valor > MAX_PRECIO ||
    Math.round(valor * 100) !== Number((valor * 100).toFixed(6))
  ) {
    return {
      campo: 'precio',
      mensaje: 'El precio debe ser un número mayor a 0, con hasta 2 decimales',
    };
  }
  return null;
}

/** Precio validado como lo guarda la base, o nulo si no tiene. */
export function precioAGuardar(valor: unknown): string | null {
  return typeof valor === 'number' ? valor.toFixed(2) : null;
}

/** La duración son minutos enteros y positivos (CP-S3-21, CP-S3-22). */
export function validarDuracion(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null || valor === '') {
    return {
      campo: 'duracionMin',
      mensaje: 'Ingresá la duración del servicio',
    };
  }
  if (
    typeof valor !== 'number' ||
    !Number.isInteger(valor) ||
    valor <= 0 ||
    valor > MAX_DURACION
  ) {
    return {
      campo: 'duracionMin',
      mensaje: `La duración debe ser de 1 a ${MAX_DURACION} minutos`,
    };
  }
  return null;
}
