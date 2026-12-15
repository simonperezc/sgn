/** Usuario del bot de Telegram de la plataforma (sin @). Opcional. */
const BOT_TELEGRAM = import.meta.env.VITE_TELEGRAM_BOT?.replace(/^@/, '')

/**
 * RF-99: después de reservar por la web, el cliente puede vincular su
 * Telegram para recibir los recordatorios y avisos de sus turnos.
 */
export default function VincularTelegram({ negocioId }: { negocioId: string }) {
  if (!BOT_TELEGRAM) return null
  return (
    <div className="aviso">
      <p>¿Querés que te recordemos el turno? Recibí los recordatorios y avisos por Telegram.</p>
      <a
        className="boton-principal"
        href={`https://t.me/${BOT_TELEGRAM}?start=vin_${negocioId}`}
        target="_blank"
        rel="noreferrer"
      >
        Recibir recordatorios por Telegram
      </a>
    </div>
  )
}
