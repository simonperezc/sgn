import type { Negocio } from './api'

export const NOMBRE_PANEL: Record<string, string> = {
  servicios: 'Servicios',
  agenda: 'Agenda',
  clientes: 'Clientes',
  finanzas: 'Finanzas',
  empleados: 'Empleados',
  tratamientos: 'Tratamientos',
  presupuestos: 'Presupuestos',
  'historial-dental': 'Historial dental',
  objetivos: 'Objetivos',
  'planes-alimentacion': 'Planes de alimentación',
}

/** Paneles que ya tienen pantalla; el resto llega en sus sprints. */
export const PANELES_DISPONIBLES = new Set([
  'servicios',
  'agenda',
  'clientes',
  'finanzas',
  'empleados',
  'tratamientos',
  'presupuestos',
])

/** El usuario puede usar el panel en este negocio (RF-55). */
export function puedeUsar(negocio: Negocio, panel: string): boolean {
  return negocio.paneles.includes(panel)
}

export function nombresDePaneles(paneles: string[]): string {
  return paneles.length === 0
    ? 'ningún panel'
    : paneles.map((panel) => NOMBRE_PANEL[panel] ?? panel).join(', ')
}
