import { useState } from 'react'
import './reserva.css'

/** Usuario del bot de Telegram de la plataforma (sin @). Opcional. */
const BOT_TELEGRAM = import.meta.env.VITE_TELEGRAM_BOT?.replace(/^@/, '')

function EnlaceCopiable({ titulo, enlace }: { titulo: string; enlace: string }) {
  const [copiado, setCopiado] = useState<boolean | null>(null)
  return (
    <fieldset>
      <legend>{titulo}</legend>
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

/**
 * Enlaces para compartir con los clientes: el formulario web (CU 7) y el bot
 * de Telegram de la plataforma, que abre la conversación con este negocio (CU 9).
 */
export default function EnlaceReservas({ negocioId }: { negocioId: string }) {
  return (
    <>
      <EnlaceCopiable
        titulo="Enlace para que tus clientes reserven"
        enlace={`${window.location.origin}/reservar/${negocioId}`}
      />
      {BOT_TELEGRAM && (
        <EnlaceCopiable
          titulo="Enlace para reservar por Telegram"
          enlace={`https://t.me/${BOT_TELEGRAM}?start=${negocioId}`}
        />
      )}
    </>
  )
}
