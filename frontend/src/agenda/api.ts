import { apiUrl } from '../auth/config'
import { cabeceras, errorDe } from '../negocios/api'

export type EstadoTurno = 'PENDIENTE_PAGO' | 'CONFIRMADO' | 'CANCELADO'

export interface ClienteResumen {
  id: string
  nombre: string
  telefono: string
}

export interface Turno {
  id: string
  fecha: string
  horaInicio: string
  horaFin: string
  estado: EstadoTurno
  canal: 'MANUAL' | 'WEB' | 'TELEGRAM'
  notaCliente: string | null
  /** Nombre que escribió el cliente al reservar por la web. */
  nombreInformado: string | null
  /** RF-40: sin pago (turnos manuales), efectivo o en línea, y su estado. */
  pago: {
    metodo: 'EFECTIVO' | 'MERCADO_PAGO'
    estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'DEVUELTO'
  } | null
  cliente: ClienteResumen
  servicio: { id: string; nombre: string; duracionMin: number }
  /** Quién lo atiende (RF-102). */
  profesional: { id: string; nombre: string }
  /** Cierre (CU 22): nulo hasta que se cierra. */
  resultado: ResultadoTurno | null
  notaCierre: string | null
  fechaCierre: string | null
  /** RF-98: último aviso al cliente por un alta, cambio o cancelación del negocio. */
  avisoCliente: 'PENDIENTE' | 'ENVIADO' | 'FALLIDO' | 'SIN_CANAL' | null
  /** Se cobra con el presupuesto de su tratamiento: no se le registra un cobro propio. */
  cobroAparte: boolean
}

const TEXTO_AVISO: Record<NonNullable<Turno['avisoCliente']>, string> = {
  PENDIENTE: 'enviando',
  ENVIADO: 'enviado por Telegram',
  FALLIDO: 'no se pudo enviar por Telegram',
  SIN_CANAL: 'no enviado, el cliente no tiene Telegram vinculado',
}

/** Texto del aviso al cliente para la agenda, o null si no hubo aviso. */
export function avisoAlCliente(turno: Turno): string | null {
  return turno.avisoCliente ? TEXTO_AVISO[turno.avisoCliente] : null
}

export type ResultadoTurno = 'REALIZADO' | 'NO_ASISTIO'

export interface DatosTurno {
  clienteId?: string
  clienteNuevo?: { nombre: string; telefono: string }
  servicioId: string | null
  /** Sin elegir en el alta, el que tenga menos turnos ese día. */
  profesionalId?: string
  fecha: string
  horaInicio: string
}

function ruta(negocioId: string): string {
  return `${apiUrl}/negocios/${negocioId}/turnos`
}

export async function listarTurnos(
  idToken: string,
  negocioId: string,
  fecha: string,
  /** Vacío: las agendas de todos. */
  profesionalId = '',
): Promise<Turno[]> {
  const parametros = new URLSearchParams({ fecha, ...(profesionalId && { profesionalId }) })
  const respuesta = await fetch(`${ruta(negocioId)}?${parametros}`, {
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as Turno[]
}

/** RF-105: quiénes atienden, para el filtro y el alta de turnos. */
export interface ProfesionalesAgenda {
  /** El usuario atiende turnos como empleado: solo ve los suyos. */
  agendaPropia: boolean
  /** `servicioIds` nulo: realiza todos los servicios. */
  profesionales: { id: string; nombre: string; servicioIds: string[] | null }[]
}

export async function listarProfesionalesAgenda(
  idToken: string,
  negocioId: string,
): Promise<ProfesionalesAgenda> {
  const respuesta = await fetch(`${ruta(negocioId)}/profesionales`, {
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as ProfesionalesAgenda
}

/** Alta (sin turnoId) o edición de un turno. */
export async function guardarTurno(
  idToken: string,
  negocioId: string,
  datos: Partial<DatosTurno>,
  turnoId?: string,
): Promise<Turno> {
  const respuesta = await fetch(turnoId ? `${ruta(negocioId)}/${turnoId}` : ruta(negocioId), {
    method: turnoId ? 'PATCH' : 'POST',
    headers: cabeceras(idToken),
    body: JSON.stringify(datos),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as Turno
}

export async function cancelarTurno(
  idToken: string,
  negocioId: string,
  turnoId: string,
): Promise<Turno> {
  const respuesta = await fetch(`${ruta(negocioId)}/${turnoId}/cancelar`, {
    method: 'POST',
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as Turno
}

/** Busca al cliente por teléfono; null si no está registrado (RF-91). */
export async function buscarClientePorTelefono(
  idToken: string,
  negocioId: string,
  telefono: string,
): Promise<ClienteResumen | null> {
  const parametros = new URLSearchParams({ telefono })
  const respuesta = await fetch(`${apiUrl}/negocios/${negocioId}/clientes?${parametros}`, {
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  const encontrados = (await respuesta.json()) as ClienteResumen[]
  return encontrados[0] ?? null
}

/** Estado de pago de un turno, para mostrar en la agenda (RF-40, CP-S4-40). */
export function estadoDePago(turno: Turno): string {
  const { pago } = turno
  if (!pago) return 'Sin pago registrado'
  if (pago.estado === 'APROBADO') {
    // Aprobado tarde, con el horario ya tomado, o cancelado después de pagar.
    return turno.estado === 'CANCELADO' ? 'Pagado: hay que devolver el pago' : 'Pagado'
  }
  if (pago.estado === 'RECHAZADO') return 'Pago rechazado'
  if (pago.estado === 'DEVUELTO') return 'Pago devuelto'
  return pago.metodo === 'EFECTIVO' ? 'Pendiente (efectivo)' : 'Pago en línea pendiente'
}

async function enviar(
  idToken: string,
  url: string,
  metodo: 'POST' | 'PATCH',
  datos: Record<string, unknown>,
): Promise<Turno> {
  const respuesta = await fetch(url, {
    method: metodo,
    headers: cabeceras(idToken),
    body: JSON.stringify(datos),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as Turno
}

/** CU 22: cierre con resultado y nota opcional (RF-86, RF-87). */
export function cerrarTurno(
  idToken: string,
  negocioId: string,
  turnoId: string,
  datos: { resultado: ResultadoTurno; nota?: string },
): Promise<Turno> {
  return enviar(idToken, `${ruta(negocioId)}/${turnoId}/cierre`, 'POST', datos)
}

/** CU 22 (1b): de un turno cerrado solo se edita la nota. */
export function editarNotaCierre(
  idToken: string,
  negocioId: string,
  turnoId: string,
  nota: string,
): Promise<Turno> {
  return enviar(idToken, `${ruta(negocioId)}/${turnoId}/cierre`, 'PATCH', { nota })
}

/** Cobro en efectivo; sin monto, se usa el del pago o el precio del servicio. */
export function registrarCobro(
  idToken: string,
  negocioId: string,
  turnoId: string,
  monto?: number,
): Promise<Turno> {
  return enviar(
    idToken,
    `${ruta(negocioId)}/${turnoId}/cobro`,
    'POST',
    monto === undefined ? {} : { monto },
  )
}

/** RF-100: turno cancelado con el pago aprobado, que el negocio tiene que devolver. */
export function esPagoADevolver(turno: Turno): boolean {
  return turno.estado === 'CANCELADO' && turno.pago?.estado === 'APROBADO'
}

/** RF-100: registra que el negocio devolvió el pago (y su gasto en finanzas). */
export function registrarDevolucion(
  idToken: string,
  negocioId: string,
  turnoId: string,
): Promise<Turno> {
  return enviar(idToken, `${ruta(negocioId)}/${turnoId}/devolucion`, 'POST', {})
}

export async function listarPendientesCierre(idToken: string, negocioId: string): Promise<Turno[]> {
  const respuesta = await fetch(`${ruta(negocioId)}/pendientes-cierre`, {
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as Turno[]
}

/** Se puede cerrar desde la hora de inicio (igual que el backend). */
export function yaEmpezo(turno: Turno, ahora = new Date()): boolean {
  const fecha = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`
  const hora = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`
  return turno.fecha < fecha || (turno.fecha === fecha && turno.horaInicio <= hora)
}

/** Se puede registrar el cobro en efectivo: confirmado y sin cobrar ni pagar en línea. */
export function esCobrable(turno: Turno): boolean {
  return (
    turno.estado === 'CONFIRMADO' &&
    !turno.cobroAparte &&
    turno.resultado !== 'NO_ASISTIO' &&
    (turno.pago === null || (turno.pago.metodo === 'EFECTIVO' && turno.pago.estado === 'PENDIENTE'))
  )
}

export const NOMBRE_RESULTADO: Record<ResultadoTurno, string> = {
  REALIZADO: 'Realizado',
  NO_ASISTIO: 'No asistió',
}

/**
 * CU 25: turno agendado dentro de un cierre o de una ausencia, o de un
 * profesional que va a dejar de atender (BAJA).
 */
export interface TurnoAResolver extends Turno {
  motivo: 'CIERRE' | 'AUSENCIA' | 'BAJA'
}

/** Resultado de una acción sobre varios turnos: los que no se pudieron traen el motivo. */
export interface ResultadoMasivo {
  resueltos: string[]
  sinResolver: { id: string; motivo: string }[]
}

export async function listarTurnosAResolver(
  idToken: string,
  negocioId: string,
  /** Con un profesional, todos sus turnos futuros, para poder darlo de baja. */
  bajaDe?: string,
): Promise<TurnoAResolver[]> {
  const consulta = bajaDe ? `?${new URLSearchParams({ profesionalId: bajaDe })}` : ''
  const respuesta = await fetch(`${ruta(negocioId)}/a-resolver${consulta}`, {
    headers: cabeceras(idToken),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as TurnoAResolver[]
}

export function cancelarAfectados(
  idToken: string,
  negocioId: string,
  turnoIds: string[],
  bajaDe?: string,
): Promise<ResultadoMasivo> {
  return resolver(idToken, `${ruta(negocioId)}/a-resolver/cancelar`, { turnoIds, bajaDe })
}

/** RF-107: a un profesional o, con null, a cualquiera que pueda. */
export function reasignarTurnos(
  idToken: string,
  negocioId: string,
  turnoIds: string[],
  profesionalId: string | null,
): Promise<ResultadoMasivo> {
  return resolver(idToken, `${ruta(negocioId)}/a-resolver/reasignar`, { turnoIds, profesionalId })
}

async function resolver(idToken: string, url: string, datos: object): Promise<ResultadoMasivo> {
  const respuesta = await fetch(url, {
    method: 'POST',
    headers: cabeceras(idToken),
    body: JSON.stringify(datos),
  })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (await respuesta.json()) as ResultadoMasivo
}
