import { apiUrl } from '../auth/config'
import { cabeceras, errorDe } from '../negocios/api'

/** Días en que el negocio no atiende (RF-106). */
export interface Cierre {
  id: string
  desde: string
  hasta: string
  descripcion: string | null
}

/** Ausencia de un profesional: días completos o una franja de un día. */
export interface Ausencia {
  id: string
  desde: string
  hasta: string
  horaInicio: string | null
  horaFin: string | null
  profesional: { id: string; nombre: string }
}

export interface Bloqueos {
  cierres: Cierre[]
  ausencias: Ausencia[]
}

async function pedir<T>(url: string, idToken: string, opciones: RequestInit = {}): Promise<T> {
  const respuesta = await fetch(url, { ...opciones, headers: cabeceras(idToken) })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return respuesta.status === 204 ? (undefined as T) : ((await respuesta.json()) as T)
}

const ruta = (negocioId: string) => `${apiUrl}/negocios/${negocioId}/bloqueos`

export function listarBloqueos(idToken: string, negocioId: string) {
  return pedir<Bloqueos>(ruta(negocioId), idToken)
}

export function registrarCierre(
  idToken: string,
  negocioId: string,
  datos: { desde: string; hasta: string; descripcion: string },
) {
  return pedir<Cierre>(`${ruta(negocioId)}/cierres`, idToken, {
    method: 'POST',
    body: JSON.stringify(datos),
  })
}

export function registrarAusencia(
  idToken: string,
  negocioId: string,
  datos: {
    profesionalId: string
    desde: string
    hasta: string
    horaInicio?: string
    horaFin?: string
  },
) {
  return pedir<Ausencia>(`${ruta(negocioId)}/ausencias`, idToken, {
    method: 'POST',
    body: JSON.stringify(datos),
  })
}

export function quitarBloqueo(
  idToken: string,
  negocioId: string,
  tipo: 'cierres' | 'ausencias',
  id: string,
) {
  return pedir<void>(`${ruta(negocioId)}/${tipo}/${id}`, idToken, { method: 'DELETE' })
}
