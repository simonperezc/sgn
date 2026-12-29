import { hoy } from '../agenda/fechas'
import type { TipoHorario } from './api'
import FranjasEditor from './FranjasEditor'
import HorarioEditor from './HorarioEditor'
import { FRANJA_VACIA, type HorarioServicio } from './horarios'

interface Props {
  valor: HorarioServicio
  onChange: (valor: HorarioServicio) => void
  error?: string
}

const OPCIONES: [TipoHorario, string][] = [
  ['NEGOCIO', 'El horario del negocio'],
  ['SEMANAL', 'Días y horarios propios'],
  ['FECHAS', 'Solo en fechas puntuales'],
]

/** Cuándo se ofrece un servicio (CU 24, 4s; RF-103). */
export default function HorarioServicioEditor({ valor, onChange, error }: Props) {
  const cambiarFechas = (fechas: HorarioServicio['fechas']) => onChange({ ...valor, fechas })

  return (
    <fieldset>
      <legend>Cuándo se ofrece</legend>
      {OPCIONES.map(([tipo, texto]) => (
        <label key={tipo} className="opcion-panel">
          <input
            type="radio"
            name="tipo-horario"
            checked={valor.tipo === tipo}
            onChange={() => onChange({ ...valor, tipo })}
          />
          {texto}
        </label>
      ))}

      {valor.tipo === 'SEMANAL' && (
        <HorarioEditor
          horario={valor.semanal}
          onChange={(semanal) => onChange({ ...valor, semanal })}
        />
      )}

      {valor.tipo === 'FECHAS' && (
        <div className="horario">
          {valor.fechas.map((puntual, indice) => (
            <div className="horario-dia" key={indice}>
              <div className="fecha-puntual">
                <input
                  type="date"
                  aria-label={`Fecha ${indice + 1}`}
                  min={hoy()}
                  value={puntual.fecha}
                  onChange={(evento) =>
                    cambiarFechas(
                      valor.fechas.map((f, i) =>
                        i === indice ? { ...f, fecha: evento.target.value } : f,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="boton-texto"
                  aria-label={`Quitar la fecha ${indice + 1}`}
                  onClick={() => cambiarFechas(valor.fechas.filter((_, i) => i !== indice))}
                >
                  Quitar fecha
                </button>
              </div>
              <FranjasEditor
                etiqueta={`Fecha ${indice + 1}`}
                franjas={puntual.franjas}
                onChange={(franjas) =>
                  cambiarFechas(
                    franjas.length === 0
                      ? valor.fechas.filter((_, i) => i !== indice)
                      : valor.fechas.map((f, i) => (i === indice ? { ...f, franjas } : f)),
                  )
                }
              />
            </div>
          ))}
          <button
            type="button"
            className="boton-texto"
            onClick={() =>
              cambiarFechas([...valor.fechas, { fecha: '', franjas: [FRANJA_VACIA] }])
            }
          >
            Agregar fecha
          </button>
        </div>
      )}

      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </fieldset>
  )
}
