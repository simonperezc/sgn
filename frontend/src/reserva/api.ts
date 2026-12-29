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
  /** Quiénes lo realizan, con su nombre visible (RF-104). */
  profesionales: { id: string; nombre: string }[]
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
  /** Sin elegir: los horarios de todos los que realizan el servicio. */
  profesionalId?: string,
): Promise<Disponibilidad> {
  const consulta = new URLSearchParams({
    servicioId,
    fecha,
    ...(profesionalId && { profesionalId }),
  })
  return pedir<Disponibilidad>(`${ruta(negocioId)}/disponibilidad?${consulta}`)
}

/** Cláusula de consentimiento para clientes, con el nombre del negocio (CU 7, paso 7). */
export interface PoliticaCliente {
  id: string
  version: string
  texto: string
}

export type MetodoPago = 'EFECTIVO' | 'MERCADO_PAGO'

export interface DatosReserva {
  servicioId: string
  /** Sin elegir ("Cualquiera"), se asigna al que tenga menos turnos ese día. */
  profesionalId?: string
  fecha: string
  horaInicio: string
  nombre: string
  telefono: string
  nota?: string
  /** Versión de la cláusula que el cliente aceptó. */
  politicaId: string
  metodoPago: MetodoPago
}

export interface ReservaCreada {
  reservaId: string
  estado: 'CONFIRMADO' | 'PENDIENTE_PAGO'
  metodoPago: MetodoPago
  estadoPago: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO'
  fecha: string
  horaInicio: string
  horaFin: string
  servicio: string
  /** Quién atiende; nulo si en el negocio atiende una sola persona. */
  profesional: string | null
  /** Pago en línea: checkout de Mercado Pago al que se redirige. */
  urlPago?: string
}

/** Estado de una reserva al volver de Mercado Pago (CU 8, paso 4). */
export interface EstadoReserva {
  reservaId: string
  estado: 'CONFIRMADA' | 'PENDIENTE' | 'NO_CONFIRMADA'
  metodoPago: MetodoPago | null
  estadoPago: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | null
  fecha: string
  horaInicio: string
  servicio: string
  /** Quién atiende; nulo si en el negocio atiende una sola persona. */
  profesional: string | null
}

/** Con el id de pago que agrega Mercado Pago al volver, el backend lo consulta antes de responder. */
export function obtenerEstadoReserva(
  negocioId: string,
  reservaId: string,
  idPagoMp?: string | null,
): Promise<EstadoReserva> {
  const consulta = idPagoMp ? `?${new URLSearchParams({ payment_id: idPagoMp })}` : ''
  return pedir<EstadoReserva>(
    `${ruta(negocioId)}/reservas/${encodeURIComponent(reservaId)}${consulta}`,
  )
}

/** El backend no tomó la reserva; trae el motivo y, si aplica, qué corregir. */
export class ReservaRechazadaError extends Error {
  readonly status: number
  readonly motivo?: string
  readonly campos: { campo: string; mensaje: string }[]
  /** CU 7 (4a): horarios libres actualizados cuando el elegido se ocupó. */
  readonly horarios?: string[]

  constructor(
    status: number,
    mensaje: string,
    detalle: { motivo?: string; campos?: { campo: string; mensaje: string }[]; horarios?: string[] },
  ) {
    super(mensaje)
    this.status = status
    this.motivo = detalle.motivo
    this.campos = detalle.campos ?? []
    this.horarios = detalle.horarios
  }
}

export function obtenerPolitica(negocioId: string): Promise<PoliticaCliente> {
  return pedir<PoliticaCliente>(`${ruta(negocioId)}/politica`)
}

export async function reservar(negocioId: string, datos: DatosReserva): Promise<ReservaCreada> {
  let respuesta: Response
  try {
    respuesta = await fetch(`${ruta(negocioId)}/reservas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
    })
  } catch {
    throw new Error(ERROR_GENERAL)
  }
  if (respuesta.ok) {
    return (await respuesta.json()) as ReservaCreada
  }
  const cuerpo = (await respuesta.json().catch(() => ({}))) as {
    message?: unknown
    motivo?: string
    campos?: { campo: string; mensaje: string }[]
    horarios?: string[]
  }
  if (respuesta.status >= 500) {
    throw new Error(ERROR_GENERAL)
  }
  const mensaje = typeof cuerpo.message === 'string' ? cuerpo.message : ERROR_GENERAL
  throw new ReservaRechazadaError(respuesta.status, mensaje, cuerpo)
}
