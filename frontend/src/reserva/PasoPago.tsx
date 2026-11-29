import type { MetodoPago } from './api'

interface Props {
  pagoEnLinea: boolean
  metodo: MetodoPago
  precio: string | null
  enviando: boolean
  error: string | null
  onMetodo: (metodo: MetodoPago) => void
  onVolver: () => void
  onConfirmar: () => void
}

/** Paso 3 de 3: forma de pago y confirmación (CU 8, paso 1; RF-37, RF-39). */
export default function PasoPago({
  pagoEnLinea,
  metodo,
  precio,
  enviando,
  error,
  onMetodo,
  onVolver,
  onConfirmar,
}: Props) {
  return (
    <div className="formulario">
      <fieldset>
        <legend>¿Cómo vas a pagar?{precio && ` Total: ${precio}`}</legend>
        <div className="opciones-servicio">
          <label className="opcion-servicio">
            <input
              type="radio"
              name="metodo"
              checked={metodo === 'EFECTIVO'}
              onChange={() => onMetodo('EFECTIVO')}
            />
            <span>
              <strong>En efectivo</strong>
              <span className="detalle">Pagás al llegar. El turno queda confirmado ahora.</span>
            </span>
          </label>
          <label className="opcion-servicio">
            <input
              type="radio"
              name="metodo"
              disabled={!pagoEnLinea}
              checked={metodo === 'MERCADO_PAGO'}
              onChange={() => onMetodo('MERCADO_PAGO')}
            />
            <span>
              <strong>En línea con Mercado Pago</strong>
              <span className="detalle">
                {pagoEnLinea
                  ? 'El turno se confirma cuando se aprueba el pago.'
                  : 'No disponible por el momento.'}
              </span>
            </span>
          </label>
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="acciones">
        <button type="button" onClick={onVolver} disabled={enviando}>
          Volver
        </button>
        <button type="button" className="boton-principal" onClick={onConfirmar} disabled={enviando}>
          {enviando ? 'Reservando…' : 'Confirmar reserva'}
        </button>
      </div>
    </div>
  )
}
