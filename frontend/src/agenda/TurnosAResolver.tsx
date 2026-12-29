import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { listarServicios, OperacionRechazadaError, type Servicio } from '../negocios/api'
import {
  cancelarAfectados,
  estadoDePago,
  listarProfesionalesAgenda,
  listarTurnosAResolver,
  type ProfesionalesAgenda,
  type ResultadoMasivo,
  type TurnoAResolver,
} from './api'
import { fechaLarga } from './fechas'
import NombreCliente from './NombreCliente'
import TurnoForm from './TurnoForm'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
  /** Sin el panel de clientes no se enlaza la ficha (CP-S5-15). */
  verClientes: boolean
}

const ERROR_GENERAL = 'No pudimos completar la operación. Probá de nuevo en unos minutos.'

const MOTIVO: Record<TurnoAResolver['motivo'], string> = {
  CIERRE: 'El negocio está cerrado ese día',
  AUSENCIA: 'El profesional está ausente',
}

interface Datos {
  turnos: TurnoAResolver[]
  servicios: Servicio[]
  equipo: ProfesionalesAgenda
}

/** Turnos agendados dentro de un cierre o una ausencia (CU 25, pasos 4 a 6). */
export default function TurnosAResolver({
  idToken,
  negocioId,
  onSesionVencida,
  verClientes,
}: Props) {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [editando, setEditando] = useState<TurnoAResolver | null>(null)
  /** Id del turno a cancelar, o "todos". */
  const [aCancelar, setACancelar] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  /** Por qué no se pudo resolver cada turno en la última acción. */
  const [sinResolver, setSinResolver] = useState<ResultadoMasivo['sinResolver']>([])
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelado = false
    Promise.all([
      listarTurnosAResolver(idToken, negocioId),
      listarServicios(idToken, negocioId),
      listarProfesionalesAgenda(idToken, negocioId),
    ])
      .then(([turnos, servicios, equipo]) => {
        if (!cancelado) setDatos({ turnos, servicios, equipo })
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else setError('No pudimos cargar los turnos. Probá de nuevo en unos minutos.')
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, onSesionVencida, version])

  async function cancelar(turnoIds: string[]) {
    setError(null)
    setAviso(null)
    setEnviando(true)
    try {
      const resultado = await cancelarAfectados(idToken, negocioId, turnoIds)
      const cantidad = resultado.resueltos.length
      setSinResolver(resultado.sinResolver)
      setAviso(cantidad === 1 ? 'Cancelaste 1 turno.' : `Cancelaste ${cantidad} turnos.`)
      setACancelar(null)
      setVersion((v) => v + 1)
    } catch (causa) {
      if (causa instanceof SesionVencidaError) onSesionVencida()
      else setError(causa instanceof OperacionRechazadaError ? causa.message : ERROR_GENERAL)
    } finally {
      setEnviando(false)
    }
  }

  const turnos = datos?.turnos ?? []

  return (
    <section>
      <h2>Turnos a resolver</h2>
      <p>
        <Link to={`/negocios/${negocioId}/agenda`}>Volver a la agenda</Link>
      </p>
      <p className="detalle">
        Quedaron dentro de un cierre o de una ausencia. Si el cliente tiene Telegram vinculado, le
        avisamos el cambio.
      </p>
      {error && <p role="alert" className="error">{error}</p>}
      {aviso && <p role="status" className="aviso">{aviso}</p>}
      {!datos && !error && <p>Cargando…</p>}
      {datos && turnos.length === 0 && <p>No hay turnos para resolver.</p>}

      {editando && datos && (
        <TurnoForm
          key={editando.id}
          idToken={idToken}
          negocioId={negocioId}
          servicios={datos.servicios}
          equipo={datos.equipo}
          profesionalInicial=""
          turno={editando}
          fechaInicial={editando.fecha}
          onSesionVencida={onSesionVencida}
          onCerrar={() => setEditando(null)}
          onGuardado={(guardado) => {
            setEditando(null)
            setSinResolver([])
            setAviso(`Moviste el turno al ${fechaLarga(guardado.fecha)}, ${guardado.horaInicio}.`)
            setVersion((v) => v + 1)
          }}
        />
      )}

      {!editando && turnos.length > 1 && (
        <div className="acciones">
          {aCancelar === 'todos' ? (
            <>
              ¿Cancelar los {turnos.length} turnos?
              <button disabled={enviando} onClick={() => void cancelar(turnos.map((t) => t.id))}>
                {enviando ? 'Cancelando…' : 'Sí, cancelar todos'}
              </button>
              <button disabled={enviando} onClick={() => setACancelar(null)}>
                No
              </button>
            </>
          ) : (
            <button onClick={() => setACancelar('todos')}>Cancelar todos</button>
          )}
        </div>
      )}

      <ul className="lista">
        {turnos.map((turno) => (
          <li key={turno.id}>
            <span>
              <strong>
                {fechaLarga(turno.fecha)}, {turno.horaInicio}–{turno.horaFin}
              </strong>{' '}
              ·{' '}
              <NombreCliente negocioId={negocioId} cliente={turno.cliente} enlace={verClientes} />{' '}
              · {turno.servicio.nombre}
              <span className="detalle-turno">Atiende: {turno.profesional.nombre}</span>
              <span className="detalle-turno">Motivo: {MOTIVO[turno.motivo]}</span>
              <span className="detalle-turno">Pago: {estadoDePago(turno)}</span>
              {sinResolver
                .filter(({ id }) => id === turno.id)
                .map(({ id, motivo }) => (
                  <span key={id} role="alert" className="detalle-turno error">
                    {motivo}
                  </span>
                ))}
            </span>
            {aCancelar === turno.id ? (
              <span className="acciones">
                ¿Cancelar este turno?
                <button disabled={enviando} onClick={() => void cancelar([turno.id])}>
                  Sí, cancelar
                </button>
                <button onClick={() => setACancelar(null)}>No</button>
              </span>
            ) : (
              <span className="acciones">
                <button
                  onClick={() => {
                    setEditando(turno)
                    setAviso(null)
                    window.scrollTo({ top: 0 })
                  }}
                >
                  Mover
                </button>
                <button onClick={() => setACancelar(turno.id)}>Cancelar</button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
