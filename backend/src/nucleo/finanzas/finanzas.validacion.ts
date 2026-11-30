import { PeriodoMeta, TipoMovimiento } from '../entities/enums';
import type { ErrorCampo } from '../negocios/negocio.validacion';
import { validarFecha } from '../turnos/turno.validacion';

const MAX_MONTO = 9_999_999_999.99;
const MAX_CONCEPTO = 200;
const MENSAJE_MONTO =
  'El monto debe ser un número mayor a 0, con hasta 2 decimales';

/** CU 12 (2a): negativo, cero o no numérico se rechaza (CP-S4-45, 46, 51). */
export function validarMonto(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null || valor === '') {
    return { campo: 'monto', mensaje: 'Ingresá el monto' };
  }
  if (
    typeof valor !== 'number' ||
    !Number.isFinite(valor) ||
    valor <= 0 ||
    valor > MAX_MONTO ||
    Math.round(valor * 100) !== Number((valor * 100).toFixed(6))
  ) {
    return { campo: 'monto', mensaje: MENSAJE_MONTO };
  }
  return null;
}

export function validarConcepto(valor: unknown): ErrorCampo | null {
  if (typeof valor !== 'string' || valor.trim() === '') {
    return { campo: 'concepto', mensaje: 'Ingresá el concepto' };
  }
  return valor.trim().length > MAX_CONCEPTO
    ? {
        campo: 'concepto',
        mensaje: `El concepto no puede superar los ${MAX_CONCEPTO} caracteres`,
      }
    : null;
}

export function validarFechaMovimiento(valor: unknown): ErrorCampo | null {
  return validarFecha(valor)
    ? { campo: 'fecha', mensaje: 'Ingresá la fecha' }
    : null;
}

export function validarTipo(valor: unknown): ErrorCampo | null {
  return Object.values(TipoMovimiento).includes(valor as TipoMovimiento)
    ? null
    : { campo: 'tipo', mensaje: 'Elegí si es un ingreso o un gasto' };
}

export function esPeriodo(valor: unknown): valor is PeriodoMeta {
  return Object.values(PeriodoMeta).includes(valor as PeriodoMeta);
}
