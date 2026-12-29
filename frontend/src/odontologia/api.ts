import { apiUrl } from '../auth/config'
import type { DatosTurno, EstadoTurno, ResultadoTurno, Turno } from '../agenda/api'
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

export type EstadoTratamiento = 'EN_CURSO' | 'FINALIZADO' | 'CANCELADO'

export const NOMBRE_ESTADO: Record<EstadoTratamiento, string> = {
  EN_CURSO: 'En curso',
  FINALIZADO: 'Finalizado',
  CANCELADO: 'Cancelado',
}

export interface TratamientoResumen {
  id: string
  nombre: string
  estado: EstadoTratamiento
  sesionesPlanificadas: number
  sesionesRealizadas: number
  /** "sesión 2 de 4" (RF-60). */
  avance: string
  paciente: Paciente
}

/** Turno vinculado, o que se puede vincular, a un tratamiento (RF-59). */
export interface Sesion {
  turnoId: string
  fecha: string
  horaInicio: string
  servicio: string
  profesional: string
  estado: EstadoTurno
  resultado: ResultadoTurno | null
}

export interface Tratamiento extends TratamientoResumen {
  sesiones: Sesion[]
  sesionesPorAgendar: number
}

export interface DatosTratamiento {
  nombre?: string
  sesionesPlanificadas?: number | null
  cancelado?: boolean
}

export interface FichaOdontologica extends Paciente {
  /** Cuándo consintió el registro de sus datos de salud; nulo si falta. */
  consentimientoSalud: string | null
  tratamientos: TratamientoResumen[]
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

const modulo = (negocioId: string) => `${apiUrl}/negocios/${negocioId}/odontologia`
const ruta = (negocioId: string) => `${modulo(negocioId)}/pacientes`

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

/** El paciente dio su consentimiento en persona. */
export function registrarConsentimiento(idToken: string, negocioId: string, clienteId: string) {
  return pedir<{ consentimientoSalud: string }>(
    `${ruta(negocioId)}/${clienteId}/consentimiento`,
    idToken,
    { method: 'POST', body: JSON.stringify({ aceptado: true }) },
  )
}

export function listarTratamientos(idToken: string, negocioId: string) {
  return pedir<TratamientoResumen[]>(`${modulo(negocioId)}/tratamientos`, idToken)
}

export function crearTratamiento(
  idToken: string,
  negocioId: string,
  clienteId: string,
  datos: DatosTratamiento,
) {
  return pedir<Tratamiento>(`${ruta(negocioId)}/${clienteId}/tratamientos`, idToken, {
    method: 'POST',
    body: JSON.stringify(datos),
  })
}

/** Operaciones sobre un tratamiento ya creado. */
export function operacionesDeTratamiento(idToken: string, negocioId: string, id: string) {
  const base = `${modulo(negocioId)}/tratamientos/${id}`
  const enviar = <T>(url: string, method: string, datos?: object) =>
    pedir<T>(url, idToken, { method, body: datos && JSON.stringify(datos) })
  return {
    obtener: () => pedir<Tratamiento>(base, idToken),
    turnosDisponibles: () => pedir<Sesion[]>(`${base}/turnos-disponibles`, idToken),
    actualizar: (datos: DatosTratamiento) => enviar<Tratamiento>(base, 'PATCH', datos),
    vincular: (turnoId: string) => enviar<Tratamiento>(`${base}/sesiones`, 'POST', { turnoId }),
    desvincular: (turnoId: string) =>
      enviar<Tratamiento>(`${base}/sesiones/${turnoId}`, 'DELETE'),
    agendar: (datos: Partial<DatosTurno>) => enviar<Turno>(`${base}/turnos`, 'POST', datos),
  }
}
