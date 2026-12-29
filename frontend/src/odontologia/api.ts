import { apiUrl } from '../auth/config'
import { cabeceras, errorDe } from '../negocios/api'

export type TipoAntecedente = 'ALERGIA' | 'CONDICION_PREEXISTENTE'

export interface Paciente {
  id: string
  nombre: string
}

/** Antecedente clínico (RF-57). No se borra: puede dejar de estar vigente. */
export interface Antecedente {
  id: string
  tipo: TipoAntecedente
  descripcion: string
  vigente: boolean
  fechaRegistro: string
}

export interface FichaOdontologica extends Paciente {
  antecedentes: Antecedente[]
}

export interface DatosAntecedente {
  tipo?: TipoAntecedente | ''
  descripcion?: string
  vigente?: boolean
}

async function pedir<T>(url: string, idToken: string, opciones: RequestInit = {}): Promise<T> {
  const respuesta = await fetch(url, { ...opciones, headers: cabeceras(idToken) })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as T
}

const ruta = (negocioId: string) => `${apiUrl}/negocios/${negocioId}/odontologia/pacientes`

export function listarPacientes(idToken: string, negocioId: string) {
  return pedir<Paciente[]>(ruta(negocioId), idToken)
}

export function obtenerFichaOdontologica(idToken: string, negocioId: string, clienteId: string) {
  return pedir<FichaOdontologica>(`${ruta(negocioId)}/${clienteId}`, idToken)
}

/** Con `antecedenteId` corrige uno existente; sin él, registra uno nuevo. */
export function guardarAntecedente(
  idToken: string,
  negocioId: string,
  clienteId: string,
  datos: DatosAntecedente,
  antecedenteId?: string,
) {
  const base = `${ruta(negocioId)}/${clienteId}/antecedentes`
  return pedir<Antecedente>(antecedenteId ? `${base}/${antecedenteId}` : base, idToken, {
    method: antecedenteId ? 'PATCH' : 'POST',
    body: JSON.stringify(datos),
  })
}
