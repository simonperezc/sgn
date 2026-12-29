import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { fechaLarga } from '../agenda/fechas'
import { SesionVencidaError } from '../auth/api'
import { listarNotificaciones, marcarLeidas, type PanelNotificaciones } from './api'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
}

const ERROR = 'No pudimos cargar las notificaciones. Probá de nuevo en unos minutos.'

/** Notificaciones del negocio (RF-36): turnos cancelados por los clientes. */
export default function Notificaciones({ idToken, negocioId, onSesionVencida }: Props) {
  const [panel, setPanel] = useState<PanelNotificaciones | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    listarNotificaciones(idToken, negocioId)
      .then((datos) => {
        if (!cancelado) setPanel(datos)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else setError(ERROR)
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, onSesionVencida])

  async function leerTodas() {
    try {
      await marcarLeidas(idToken, negocioId)
      setPanel(
        (actual) =>
          actual && {
            noLeidas: 0,
            notificaciones: actual.notificaciones.map((n) => ({ ...n, leida: true })),
          },
      )
    } catch (causa) {
      if (causa instanceof SesionVencidaError) onSesionVencida()
      else setError('No pudimos marcar las notificaciones. Probá de nuevo en unos minutos.')
    }
  }

  return (
    <section>
      <h2>Notificaciones</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!panel && !error && <p>Cargando…</p>}
      {panel && panel.notificaciones.length === 0 && <p>No tenés notificaciones.</p>}
      {panel && panel.noLeidas > 0 && (
        <p>
          <button type="button" onClick={() => void leerTodas()}>
            Marcar todas como leídas
          </button>
        </p>
      )}
      <ul className="lista">
        {panel?.notificaciones.map((n) => (
          <li key={n.id}>
            <span>
              {!n.leida && <strong className="etiqueta">Nueva · </strong>}
              <strong>{n.turno.cliente}</strong> canceló su turno de {n.turno.servicio} con{' '}
              {n.turno.profesional} del{' '}
              {fechaLarga(n.turno.fecha)} a las {n.turno.horaInicio}.
              <span className="detalle-turno">
                El horario quedó libre en la agenda.{' '}
                <Link to={`/negocios/${negocioId}/agenda`}>Ver agenda</Link>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
