import {
  DIAS,
  type Franja,
  type Horario,
  type HorarioPorFechas,
  type Servicio,
  type TipoHorario,
} from './api'
import { errorEnFranjas } from './validacion'

export const FRANJA_VACIA: Franja = { inicio: '', fin: '' }

/** Una fecha puntual mientras se edita: puede no tener la fecha elegida. */
export interface FechaPuntual {
  fecha: string
  franjas: Franja[]
}

/** Horario de un servicio mientras se edita (RF-103). */
export interface HorarioServicio {
  tipo: TipoHorario
  semanal: Horario
  fechas: FechaPuntual[]
}

/** Lo semanal arranca copiado del negocio; las fechas que ya pasaron no se muestran. */
export function horarioParaEditar(
  servicio: Servicio | null,
  horarioNegocio: Horario,
  hoy: string,
): HorarioServicio {
  const tipo = servicio?.tipoHorario ?? 'NEGOCIO'
  return {
    tipo,
    semanal: tipo === 'SEMANAL' ? (servicio?.horario as Horario) : horarioNegocio,
    fechas:
      tipo === 'FECHAS'
        ? Object.entries(servicio?.horario as HorarioPorFechas)
            .filter(([fecha]) => fecha >= hoy)
            .map(([fecha, franjas]) => ({ fecha, franjas }))
        : [{ fecha: '', franjas: [FRANJA_VACIA] }],
  }
}

/** Primer error del horario semanal, o null. */
export function errorEnSemana(horario: Horario): string | null {
  const franjas = Object.values(horario).flat()
  return franjas.length === 0 ? 'Elegí al menos un día de atención' : errorEnFranjas(franjas)
}

export function errorEnHorario({ tipo, semanal, fechas }: HorarioServicio): string | null {
  if (tipo === 'NEGOCIO') return null
  if (tipo === 'SEMANAL') return errorEnSemana(semanal)
  if (fechas.length === 0) return 'Agregá al menos una fecha'
  if (fechas.some(({ fecha }) => fecha === '')) return 'Elegí el día de cada fecha'
  if (new Set(fechas.map(({ fecha }) => fecha)).size < fechas.length) {
    return 'Hay una fecha repetida: cargá todas sus franjas juntas'
  }
  if (fechas.some(({ franjas }) => franjas.length === 0)) {
    return 'Agregá al menos una franja en cada fecha'
  }
  return errorEnFranjas(fechas.flatMap(({ franjas }) => franjas))
}

/** Como lo recibe el servidor. */
export function horarioAGuardar({ tipo, semanal, fechas }: HorarioServicio) {
  return {
    tipoHorario: tipo,
    horario:
      tipo === 'NEGOCIO'
        ? null
        : tipo === 'SEMANAL'
          ? semanal
          : Object.fromEntries(fechas.map(({ fecha, franjas }) => [fecha, franjas])),
  }
}

function textoFranjas(franjas: Franja[]): string {
  return franjas.map(({ inicio, fin }) => `${inicio} a ${fin}`).join(' y ')
}

/** Por ejemplo, "Lunes, Martes: 09:00 a 13:00 · Sábado: 10:00 a 12:00". */
export function resumenSemana(horario: Horario): string {
  const dias = new Map<string, string[]>()
  for (const [dia, etiqueta] of DIAS) {
    const franjas = horario[dia]
    if (!franjas?.length) continue
    const texto = textoFranjas(franjas)
    dias.set(texto, [...(dias.get(texto) ?? []), etiqueta])
  }
  return [...dias].map(([texto, etiquetas]) => `${etiquetas.join(', ')}: ${texto}`).join(' · ')
}

/** Descripción del horario propio de un servicio, o null si usa el del negocio. */
export function resumenServicio(servicio: Servicio, hoy: string): string | null {
  if (servicio.tipoHorario === 'NEGOCIO') return null
  if (servicio.tipoHorario === 'SEMANAL') return resumenSemana(servicio.horario as Horario)
  const proximas = Object.entries(servicio.horario as HorarioPorFechas).filter(
    ([fecha]) => fecha >= hoy,
  )
  if (proximas.length === 0) return 'Sin fechas próximas'
  return proximas
    .map(([fecha, franjas]) => {
      const [anio, mes, dia] = fecha.split('-')
      return `${dia}/${mes}/${anio}: ${textoFranjas(franjas)}`
    })
    .join(' · ')
}
