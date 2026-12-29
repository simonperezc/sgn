import type { Franja, Horario } from './api'

export type Errores = Record<string, string>

/** Error en las horas de las franjas, o null si están completas y en orden. */
export function errorEnFranjas(franjas: Franja[]): string | null {
  if (franjas.some((franja) => !franja.inicio || !franja.fin)) {
    return 'Completá las horas de inicio y fin de cada franja'
  }
  if (franjas.some((franja) => franja.fin <= franja.inicio)) {
    return 'La hora de fin debe ser posterior a la de inicio'
  }
  return null
}

/** Devuelve los errores de nombre y horario del negocio (RF-17). */
export function validarDatos(nombre: string, horario: Horario): Errores {
  const errores: Errores = {}
  if (nombre.trim() === '') {
    errores.nombre = 'Ingresá el nombre del negocio'
  }
  const franjas = Object.values(horario).flat()
  if (franjas.length === 0) {
    errores.horarioDisponible = 'Definí el horario disponible del negocio'
  } else {
    const error = errorEnFranjas(franjas)
    if (error) errores.horarioDisponible = error
  }
  return errores
}
