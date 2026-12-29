import { SesionVencidaError } from '../auth/api'
import { DatosInvalidosError, OperacionRechazadaError } from '../negocios/api'
import type { Errores } from '../negocios/validacion'

/** Traduce un error del backend a mensajes por campo; null si la sesión venció. */
export function leerErrores(causa: unknown): Errores | null {
  if (causa instanceof SesionVencidaError) return null
  if (causa instanceof DatosInvalidosError) {
    return Object.fromEntries(causa.campos.map((c) => [c.campo, c.mensaje]))
  }
  return {
    general:
      causa instanceof OperacionRechazadaError
        ? causa.message
        : 'No pudimos completar la operación. Probá de nuevo en unos minutos.',
  }
}
