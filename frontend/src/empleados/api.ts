import { apiUrl } from '../auth/config'
import { cabeceras, errorDe, type Horario } from '../negocios/api'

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

/** RF-107: si el rechazo es por turnos futuros, de quién son. */
export function conTurnosFuturos(detalle: Record<string, unknown>): string | null {
  return detalle.motivo === 'TURNOS_FUTUROS' && typeof detalle.profesionalId === 'string'
    ? detalle.profesionalId
    : null
}

/** Integrante del negocio que puede atender turnos (CU 24, RF-101). */
export interface Profesional {
  id: string
  nombre: string
  /** El nombre que ven los clientes al reservar. */
  nombreVisible: string
  esDueno: boolean
  atiende: boolean
  todosLosServicios: boolean
  servicioIds: string[]
  /** RF-103: nulo si sigue el horario del servicio o el del negocio. */
  horario: Horario | null
}

export type CambiosProfesional = Pick<
  Profesional,
  'nombreVisible' | 'atiende' | 'todosLosServicios' | 'horario'
> & { servicioIds?: string[] }

function rutaProfesionales(negocioId: string): string {
  return `${apiUrl}/negocios/${negocioId}/profesionales`
}

export function listarProfesionales(idToken: string, negocioId: string) {
  return pedir<Profesional[]>(rutaProfesionales(negocioId), idToken)
}

export function guardarProfesional(
  idToken: string,
  negocioId: string,
  profesionalId: string,
  cambios: CambiosProfesional,
) {
  return pedir<Profesional>(`${rutaProfesionales(negocioId)}/${profesionalId}`, idToken, {
    method: 'PATCH',
    body: JSON.stringify(cambios),
  })
}
