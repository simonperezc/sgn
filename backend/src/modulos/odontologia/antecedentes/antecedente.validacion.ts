import type { ErrorCampo } from '../../../nucleo/negocios/negocio.validacion';
import { TipoAntecedente } from '../entities/enums';

const MAX_DESCRIPCION = 1000;

/** CP-S6-06: hay que elegir el tipo. */
export function validarTipo(valor: unknown): ErrorCampo | null {
  return Object.values(TipoAntecedente).includes(valor as TipoAntecedente)
    ? null
    : { campo: 'tipo', mensaje: 'Elegí el tipo de antecedente' };
}

/** CP-S6-05: la descripción es obligatoria. */
export function validarDescripcion(valor: unknown): ErrorCampo | null {
  if (typeof valor !== 'string' || valor.trim() === '') {
    return {
      campo: 'descripcion',
      mensaje: 'Ingresá la descripción del antecedente',
    };
  }
  return valor.trim().length > MAX_DESCRIPCION
    ? {
        campo: 'descripcion',
        mensaje: `La descripción no puede superar los ${MAX_DESCRIPCION} caracteres`,
      }
    : null;
}

export function validarVigente(valor: unknown): ErrorCampo | null {
  return typeof valor === 'boolean'
    ? null
    : { campo: 'vigente', mensaje: 'Indicá si el antecedente sigue vigente' };
}
