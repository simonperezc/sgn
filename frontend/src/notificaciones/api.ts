import { apiUrl } from '../auth/config'
import { cabeceras, errorDe } from '../negocios/api'

export interface Notificacion {
  id: string
  tipo: 'CANCELACION_CLIENTE'
  leida: boolean
  creadaEn: string
  turno: {
    id: string
    fecha: string
    horaInicio: string
    cliente: string
    servicio: string
    profesional: string
  }
}

export interface PanelNotificaciones {
  noLeidas: number
  notificaciones: Notificacion[]
}

/** RF-36: avisos al negocio, por ejemplo turnos cancelados por el cliente. */
export async function listarNotificaciones(
  idToken: string,
  negocioId: string,
): Promise<PanelNotificaciones> {
  const respuesta = await fetch(`${apiUrl}/negocios/${negocioId}/notificaciones`, {
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) throw await errorDe(respuesta)
  return (await respuesta.json()) as PanelNotificaciones
}

export async function marcarLeidas(idToken: string, negocioId: string): Promise<void> {
  const respuesta = await fetch(`${apiUrl}/negocios/${negocioId}/notificaciones/leidas`, {
    method: 'POST',
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) throw await errorDe(respuesta)
}
