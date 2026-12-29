import { apiUrl } from '../auth/config'
import { cabeceras, errorDe } from '../negocios/api'

export type Periodo = 'SEMANAL' | 'MENSUAL' | 'ANUAL'
export type TipoMovimiento = 'INGRESO' | 'GASTO'

export type OrigenMovimiento =
  | 'MANUAL'
  | 'PAGO_TURNO'
  | 'DEVOLUCION'
  | 'PAGO_PRESUPUESTO'
  | 'ANULACION_PAGO'

/** De dónde viene un movimiento que se registró solo. */
export const NOMBRE_ORIGEN: Record<Exclude<OrigenMovimiento, 'MANUAL'>, string> = {
  PAGO_TURNO: 'Pago de un turno',
  DEVOLUCION: 'Devolución de un turno',
  PAGO_PRESUPUESTO: 'Pago de un presupuesto',
  ANULACION_PAGO: 'Anulación de un pago',
}

export interface Movimiento {
  id: string
  tipo: TipoMovimiento
  /** Pesos uruguayos como string ("1250.50"), exacto. */
  monto: string
  concepto: string
  fecha: string
  origen: OrigenMovimiento
  /** Los ingresos de pagos de turnos no se editan ni se eliminan. */
  editable: boolean
}

export interface Resumen {
  periodo: Periodo
  desde: string
  hasta: string
  ingresos: string
  gastos: string
  balance: string
  meta: { periodo: Periodo; monto: string; porcentaje: number; cumplida: boolean } | null
  movimientos: Movimiento[]
  estadisticas: {
    clientesAtendidos: number
    serviciosRealizados: number
    masDemandados: { servicio: string; cantidad: number }[]
    inasistencias: number
  }
}

export interface DatosMovimiento {
  tipo: TipoMovimiento
  monto: number | null
  concepto: string
  fecha: string
}

function ruta(negocioId: string): string {
  return `${apiUrl}/negocios/${negocioId}/finanzas`
}

async function pedir<T>(url: string, idToken: string, opciones: RequestInit = {}): Promise<T> {
  const respuesta = await fetch(url, { ...opciones, headers: cabeceras(idToken) })
  if (!respuesta.ok) {
    throw await errorDe(respuesta)
  }
  return (respuesta.status === 204 ? undefined : await respuesta.json()) as T
}

export function obtenerResumen(
  idToken: string,
  negocioId: string,
  periodo: Periodo,
  fecha: string,
): Promise<Resumen> {
  const consulta = new URLSearchParams({ periodo, fecha })
  return pedir(`${ruta(negocioId)}/resumen?${consulta}`, idToken)
}

/** Alta (sin movimientoId) o edición de un movimiento cargado a mano (RF-45, RF-46). */
export function guardarMovimiento(
  idToken: string,
  negocioId: string,
  datos: DatosMovimiento,
  movimientoId?: string,
): Promise<Movimiento> {
  return pedir(
    movimientoId ? `${ruta(negocioId)}/movimientos/${movimientoId}` : `${ruta(negocioId)}/movimientos`,
    idToken,
    { method: movimientoId ? 'PATCH' : 'POST', body: JSON.stringify(datos) },
  )
}

export function eliminarMovimiento(
  idToken: string,
  negocioId: string,
  movimientoId: string,
): Promise<void> {
  return pedir(`${ruta(negocioId)}/movimientos/${movimientoId}`, idToken, { method: 'DELETE' })
}

/** RF-47: una meta por tipo de período; definirla de nuevo la reemplaza. */
export function definirMeta(
  idToken: string,
  negocioId: string,
  periodo: Periodo,
  monto: number | null,
): Promise<{ periodo: Periodo; monto: string }> {
  return pedir(`${ruta(negocioId)}/metas/${periodo}`, idToken, {
    method: 'PUT',
    body: JSON.stringify({ monto }),
  })
}

export function quitarMeta(idToken: string, negocioId: string, periodo: Periodo): Promise<void> {
  return pedir(`${ruta(negocioId)}/metas/${periodo}`, idToken, { method: 'DELETE' })
}
