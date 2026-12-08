import { NOMBRE_PANEL } from '../negocios/paneles'

interface Props {
  leyenda: string
  asignables: string[]
  elegidos: string[]
  onCambio: (paneles: string[]) => void
  deshabilitado?: boolean
}

/** Casillas para elegir paneles, en el orden de la plantilla (RF-54, RF-55). */
export default function SelectorPaneles({
  leyenda,
  asignables,
  elegidos,
  onCambio,
  deshabilitado = false,
}: Props) {
  return (
    <fieldset disabled={deshabilitado}>
      <legend>{leyenda}</legend>
      {asignables.map((panel) => (
        <label key={panel} className="opcion-panel">
          <input
            type="checkbox"
            checked={elegidos.includes(panel)}
            onChange={(evento) =>
              onCambio(
                evento.target.checked
                  ? asignables.filter((p) => p === panel || elegidos.includes(p))
                  : elegidos.filter((p) => p !== panel),
              )
            }
          />
          {NOMBRE_PANEL[panel] ?? panel}
        </label>
      ))}
    </fieldset>
  )
}
