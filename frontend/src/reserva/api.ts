import { apiUrl } from '../auth/config'

/** Datos públicos del negocio para el formulario de reserva (RF-27, RF-28). */
export interface NegocioPublico {
  id: string
  nombre: string
  direccion: string | null
  contacto: string | null
  tieneFoto: boolean
  servicios: ServicioPublico[]
  pagoEnLinea: boolean
}

export interface ServicioPublico {
  id: string
  nombre: string
  duracionMin: number
  precio: string | null
}

export interface Disponibilidad {
  fecha: string
  /** Falso si el negocio no atiende ese día de la semana. */
  atiende: boolean
  horarios: string[]
}

/** CP-S4-02: el enlace no corresponde a ningún negocio. */
export class NegocioNoEncontradoError extends Error {}

const ERROR_GENERAL = 'No pudimos cargar la información. Probá de nuevo en unos minutos.'

function ruta(negocioId: string): string {
  return `${apiUrl}/publico/negocios/${encodeURIComponent(negocioId)}`
}

export function urlFotoPublica(negocioId: string): string {
  return `${ruta(negocioId)}/foto`
}

/** Mensaje del backend para errores del usuario (400, 404, 429); nunca detalles técnicos. */
async function errorDe(respuesta: Response): Promise<Error> {
  const cuerpo = (await respuesta.json().catch(() => ({}))) as { message?: unknown }
  const mensaje =
    respuesta.status < 500 && typeof cuerpo.message === 'string' ? cuerpo.message : ERROR_GENERAL
  return new Error(mensaje)
}

async function pedir<T>(url: string): Promise<T> {
  let respuesta: Response
  try {
    respuesta = await fetch(url)
  } catch {
    throw new Error(ERROR_GENERAL)
  }
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as T
}

export async function obtenerNegocioPublico(negocioId: string): Promise<NegocioPublico> {
  try {
    return await pedir<NegocioPublico>(ruta(negocioId))
  } catch (error) {
    if (error instanceof Error && error.message === 'No encontramos el negocio') {
      throw new NegocioNoEncontradoError(error.message)
    }
    throw error
  }
}

export function obtenerDisponibilidad(
  negocioId: string,
  servicioId: string,
  fecha: string,
): Promise<Disponibilidad> {
  const consulta = new URLSearchParams({ servicioId, fecha })
  return pedir<Disponibilidad>(`${ruta(negocioId)}/disponibilidad?${consulta}`)
}
