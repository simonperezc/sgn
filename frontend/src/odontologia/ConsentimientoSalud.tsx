import { useState } from 'react'
import { obtenerPolitica } from '../reserva/api'
import { registrarConsentimiento } from './api'
import { leerErrores } from './errores'

interface Props {
  idToken: string
  negocioId: string
  clienteId: string
  /** Cuándo consintió; nulo si falta. */
  fecha: string | null
  onCambio: () => void
  onSesionVencida: () => void
}

/**
 * Consentimiento del paciente para registrar sus datos de salud. Quien reservó
 * por la web o el bot ya lo dio; a quien se cargó a mano se le pide en persona.
 */
export default function ConsentimientoSalud({
  idToken,
  negocioId,
  clienteId,
  fecha,
  onCambio,
  onSesionVencida,
}: Props) {
  const [aceptado, setAceptado] = useState(false)
  const [texto, setTexto] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  if (fecha) {
    return (
      <p>
        <small>
          Consentimiento para datos de salud: {new Date(fecha).toLocaleDateString('es-UY')}
        </small>
      </p>
    )
  }

  async function intentar(accion: () => Promise<void>) {
    setError(null)
    setGuardando(true)
    try {
      await accion()
    } catch (causa) {
      const leidos = leerErrores(causa)
      if (leidos) setError(leidos.general ?? leidos.aceptado ?? null)
      else onSesionVencida()
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="formulario">
      <h3>Consentimiento del paciente</h3>
      <p>
        Para registrar antecedentes o tratamientos hace falta su consentimiento. Mostrale la
        cláusula antes de marcarlo.
      </p>
      {texto === null ? (
        <p className="acciones">
          <button
            disabled={guardando}
            onClick={() =>
              void intentar(async () => setTexto((await obtenerPolitica(negocioId)).texto))
            }
          >
            Ver la cláusula
          </button>
        </p>
      ) : (
        <p className="texto-clausula">{texto}</p>
      )}
      <label className="opcion-panel">
        <input
          type="checkbox"
          checked={aceptado}
          onChange={(e) => setAceptado(e.target.checked)}
        />
        El paciente leyó la cláusula y dio su consentimiento
      </label>
      {error && <span role="alert" className="error">{error}</span>}
      <div className="acciones">
        <button
          disabled={!aceptado || guardando}
          onClick={() =>
            void intentar(async () => {
              await registrarConsentimiento(idToken, negocioId, clienteId)
              onCambio()
            })
          }
        >
          Registrar consentimiento
        </button>
      </div>
    </div>
  )
}
