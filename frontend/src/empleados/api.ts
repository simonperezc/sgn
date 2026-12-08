import { apiUrl } from '../auth/config'
import { cabeceras, errorDe } from '../negocios/api'

export interface Empleado {
  id: string
  nombre: string
  correo: string
  /** Nulo: usa los paneles por defecto del negocio (RF-54). */
  paneles: string[] | null
  panelesEfectivos: string[]
}

export interface PanelEmpleados {
  panelesAsignables: string[]
  panelesDefecto: string[]
  empleados: Empleado[]
}

function ruta(negocioId: string): string {
  return `${apiUrl}/negocios/${negocioId}/empleados`
}

async function pedir<T>(url: string, idToken: string, opciones: RequestInit = {}): Promise<T> {
  const respuesta = await fetch(url, { ...opciones, headers: cabeceras(idToken) })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return respuesta.status === 204 ? (undefined as T) : ((await respuesta.json()) as T)
}

export function obtenerPanelEmpleados(idToken: string, negocioId: string) {
  return pedir<PanelEmpleados>(ruta(negocioId), idToken)
}

/** RF-52: agrega como empleado a un usuario registrado, por su correo. */
export function agregarEmpleado(idToken: string, negocioId: string, correo: string) {
  return pedir<Empleado>(ruta(negocioId), idToken, {
    method: 'POST',
    body: JSON.stringify({ correo }),
  })
}

/** RF-55: paneles individuales; con null vuelve a los por defecto. */
export function cambiarPanelesEmpleado(
  idToken: string,
  negocioId: string,
  empleadoId: string,
  paneles: string[] | null,
) {
  return pedir<Empleado>(`${ruta(negocioId)}/${empleadoId}`, idToken, {
    method: 'PATCH',
    body: JSON.stringify({ paneles }),
  })
}

/** RF-54: paneles que ven los empleados sin permisos individuales. */
export function cambiarPanelesDefecto(idToken: string, negocioId: string, paneles: string[]) {
  return pedir<PanelEmpleados>(`${ruta(negocioId)}/paneles-defecto`, idToken, {
    method: 'PUT',
    body: JSON.stringify({ paneles }),
  })
}

/** RF-53: desvincula al empleado; pierde el acceso al negocio. */
export function quitarEmpleado(idToken: string, negocioId: string, empleadoId: string) {
  return pedir<void>(`${ruta(negocioId)}/${empleadoId}`, idToken, { method: 'DELETE' })
}
