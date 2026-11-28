import { useState } from 'react'
import './reserva.css'

/** Enlace público del formulario de reserva para compartir con los clientes (CU 7). */
export default function EnlaceReservas({ negocioId }: { negocioId: string }) {
  const enlace = `${window.location.origin}/reservar/${negocioId}`
  const [copiado, setCopiado] = useState<boolean | null>(null)

  return (
    <fieldset>
      <legend>Enlace para que tus clientes reserven</legend>
      <div className="enlace-reservas">
        <code>{enlace}</code>
        <button
          type="button"
          className="boton-texto"
          onClick={() => {
            navigator.clipboard.writeText(enlace).then(
              () => setCopiado(true),
              () => setCopiado(false),
            )
          }}
        >
          Copiar
        </button>
        <a href={enlace} target="_blank" rel="noreferrer">
          Abrir
        </a>
      </div>
      {copiado === true && <span role="status">Enlace copiado.</span>}
      {copiado === false && (
        <span role="alert" className="error">
          No se pudo copiar. Seleccioná el enlace y copialo a mano.
        </span>
      )}
    </fieldset>
  )
}
