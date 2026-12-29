import type { ErrorCampo } from '../negocios/negocio.validacion';

export const MAX_NOMBRE_VISIBLE = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && UUID.test(valor);
}

/** Nombre visible inicial: el de la cuenta, dentro del largo permitido. */
export function nombreVisibleInicial(nombre: string): string {
  return nombre.trim().slice(0, MAX_NOMBRE_VISIBLE);
}

export function validarNombreVisible(valor: unknown): ErrorCampo | null {
  if (typeof valor !== 'string' || valor.trim() === '') {
    return {
      campo: 'nombreVisible',
      mensaje: 'Ingresá el nombre que van a ver los clientes',
    };
  }
  return valor.trim().length > MAX_NOMBRE_VISIBLE
    ? {
        campo: 'nombreVisible',
        mensaje: `El nombre no puede superar los ${MAX_NOMBRE_VISIBLE} caracteres`,
      }
    : null;
}

export function validarSiNo(campo: string, valor: unknown): ErrorCampo | null {
  return typeof valor === 'boolean'
    ? null
    : { campo, mensaje: 'Indicá sí o no' };
}

/** "Algunos servicios" exige elegir al menos uno (CU 24, 3a; CP-S6-58). */
export function validarServicioIds(valor: unknown): ErrorCampo | null {
  return Array.isArray(valor) && valor.length > 0 && valor.every(esUuid)
    ? null
    : { campo: 'servicioIds', mensaje: 'Elegí al menos un servicio' };
}
