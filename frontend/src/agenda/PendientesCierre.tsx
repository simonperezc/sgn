import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import AccionesCierre from './AccionesCierre'
import NombreCliente from './NombreCliente'
import { estadoDePago, listarPendientesCierre, type Turno } from './api'
import { fechaLarga } from './fechas'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
  /** Sin el panel de clientes no se enlaza la ficha (CP-S5-15). */
  verClientes: boolean
}

/** Turnos confirmados que ya empezaron y no se cerraron (CU 22, paso 1). */
export default function PendientesCierre({
  idToken,
  negocioId,
  onSesionVencida,
  verClientes,
}: Props) {
  const [turnos, setTurnos] = useState<Turno[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    listarPendientesCierre(idToken, negocioId)
      .then((pendientes) => {
        if (!cancelado) setTurnos(pendientes)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else setError('No pudimos cargar los turnos pendientes. Probá de nuevo en unos minutos.')
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, onSesionVencida])

  return (
    <section>
      <h2>Turnos pendientes de cierre</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {turnos && turnos.length === 0 && <p>No hay turnos pendientes de cierre.</p>}
      <ul className="lista">
        {turnos?.map((turno) => (
          <li key={turno.id}>
            <span>
              <strong>
                {fechaLarga(turno.fecha)}, {turno.horaInicio}–{turno.horaFin}
              </strong>{' '}
              ·{' '}
              <NombreCliente negocioId={negocioId} cliente={turno.cliente} enlace={verClientes} />{' '}
              · {turno.servicio.nombre}
              <span className="detalle-turno">Atiende: {turno.profesional.nombre}</span>
              <span className="detalle-turno">Pago: {estadoDePago(turno)}</span>
            </span>
            <AccionesCierre
              idToken={idToken}
              negocioId={negocioId}
              turno={turno}
              onSesionVencida={onSesionVencida}
              onActualizado={(actualizado) =>
                setTurnos((actuales) =>
                  // Cerrado, sale de la lista; si solo se cobró, se actualiza.
                  actualizado.resultado
                    ? (actuales ?? []).filter((t) => t.id !== actualizado.id)
                    : (actuales ?? []).map((t) => (t.id === actualizado.id ? actualizado : t)),
                )
              }
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
