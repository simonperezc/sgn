import type { Periodo } from './api'

/** Mueve la fecha de referencia un período hacia atrás (-1) o adelante (1). */
export function moverPeriodo(periodo: Periodo, fecha: string, sentido: 1 | -1): string {
  const d = new Date(`${fecha}T00:00:00Z`)
  if (periodo === 'SEMANAL') d.setUTCDate(d.getUTCDate() + 7 * sentido)
  else if (periodo === 'MENSUAL') {
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + sentido)
  } else d.setUTCFullYear(d.getUTCFullYear() + sentido)
  return d.toISOString().slice(0, 10)
}

function formato(fecha: string, opciones: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('es-UY', { ...opciones, timeZone: 'UTC' }).format(
    new Date(`${fecha}T00:00:00Z`),
  )
}

/** Por ejemplo, "Noviembre de 2026", "2026" o "Semana del 23/11 al 29/11/2026". */
export function nombreDelPeriodo(periodo: Periodo, desde: string, hasta: string): string {
  if (periodo === 'ANUAL') return desde.slice(0, 4)
  if (periodo === 'MENSUAL') {
    const mes = formato(desde, { month: 'long', year: 'numeric' })
    return mes.charAt(0).toUpperCase() + mes.slice(1)
  }
  return `Semana del ${formato(desde, { day: '2-digit', month: '2-digit' })} al ${formato(hasta, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })}`
}

export const NOMBRE_PERIODO: Record<Periodo, string> = {
  SEMANAL: 'Semana',
  MENSUAL: 'Mes',
  ANUAL: 'Año',
}

export const NOMBRE_META: Record<Periodo, string> = {
  SEMANAL: 'semanal',
  MENSUAL: 'mensual',
  ANUAL: 'anual',
}
