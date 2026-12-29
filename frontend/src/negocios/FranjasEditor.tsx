import type { Franja } from './api'
import { FRANJA_VACIA } from './horarios'

interface Props {
  /** Día o fecha, para nombrar cada campo. */
  etiqueta: string
  franjas: Franja[]
  onChange: (franjas: Franja[]) => void
}

/** Franjas de atención de un día o de una fecha. */
export default function FranjasEditor({ etiqueta, franjas, onChange }: Props) {
  return (
    <div className="horario-franjas">
      {franjas.map((franja, indice) => {
        const cambiar = (cambios: Partial<Franja>) =>
          onChange(
            franjas.map((actual, i) => (i === indice ? { ...actual, ...cambios } : actual)),
          )
        return (
          <div className="horario-franja" key={indice}>
            <input
              type="time"
              aria-label={`${etiqueta}: hora de inicio`}
              value={franja.inicio}
              onChange={(evento) => cambiar({ inicio: evento.target.value })}
            />
            <span>a</span>
            <input
              type="time"
              aria-label={`${etiqueta}: hora de fin`}
              value={franja.fin}
              onChange={(evento) => cambiar({ fin: evento.target.value })}
            />
            <button
              type="button"
              className="boton-texto"
              aria-label={`Quitar franja del ${etiqueta}`}
              onClick={() => onChange(franjas.filter((_, i) => i !== indice))}
            >
              Quitar
            </button>
          </div>
        )
      })}
      {franjas.length > 0 && (
        <button
          type="button"
          className="boton-texto"
          onClick={() => onChange([...franjas, FRANJA_VACIA])}
        >
          Agregar franja
        </button>
      )}
    </div>
  )
}
