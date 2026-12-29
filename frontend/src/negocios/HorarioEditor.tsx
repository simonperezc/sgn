import { DIAS, type DiaSemana, type Franja, type Horario } from './api'
import FranjasEditor from './FranjasEditor'
import { FRANJA_VACIA } from './horarios'

interface Props {
  horario: Horario
  onChange: (horario: Horario) => void
}

/** Horario de atención por día, con una o más franjas (corte al mediodía). */
export default function HorarioEditor({ horario, onChange }: Props) {
  function cambiarDia(dia: DiaSemana, franjas: Franja[]) {
    const nuevo = { ...horario }
    if (franjas.length > 0) {
      nuevo[dia] = franjas
    } else {
      delete nuevo[dia]
    }
    onChange(nuevo)
  }

  return (
    <div className="horario">
      {DIAS.map(([dia, etiqueta]) => {
        const franjas = horario[dia] ?? []
        return (
          <div className="horario-dia" key={dia}>
            <label className="horario-abierto">
              <input
                type="checkbox"
                checked={franjas.length > 0}
                onChange={(evento) =>
                  cambiarDia(dia, evento.target.checked ? [FRANJA_VACIA] : [])
                }
              />
              {etiqueta}
            </label>
            <FranjasEditor
              etiqueta={etiqueta}
              franjas={franjas}
              onChange={(nuevas) => cambiarDia(dia, nuevas)}
            />
          </div>
        )
      })}
    </div>
  )
}
