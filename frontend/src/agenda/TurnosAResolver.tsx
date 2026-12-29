import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { listarServicios, OperacionRechazadaError, type Servicio } from '../negocios/api'
import {
  cancelarAfectados,
  estadoDePago,
  listarProfesionalesAgenda,
  listarTurnosAResolver,
  reasignarTurnos,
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
  BAJA: 'Va a dejar de atender',
}

interface Datos {
  turnos: TurnoAResolver[]
  servicios: Servicio[]
  equipo: ProfesionalesAgenda
}

/**
 * Turnos agendados dentro de un cierre o una ausencia (CU 25, pasos 4 a 6) o,
 * con ?profesional=, todos los futuros de alguien que se quiere dar de baja
 * (RF-107): se reasignan, se mueven o se cancelan.
 */
export default function TurnosAResolver({
  idToken,
  negocioId,
  onSesionVencida,
  verClientes,
}: Props) {
  const [parametros] = useSearchParams()
  const bajaDe = parametros.get('profesional') ?? undefined
  const [datos, setDatos] = useState<Datos | null>(null)
  const [editando, setEditando] = useState<TurnoAResolver | null>(null)
  /** Id del turno a cancelar, o "todos". */
  const [aCancelar, setACancelar] = useState<string | null>(null)
  /** Vacío: cualquiera que pueda. */
  const [destino, setDestino] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  /** Por qué no se pudo resolver cada turno en la última acción. */
  const [sinResolver, setSinResolver] = useState<ResultadoMasivo['sinResolver']>([])
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelado = false
    Promise.all([
      listarTurnosAResolver(idToken, negocioId, bajaDe),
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
  }, [idToken, negocioId, bajaDe, onSesionVencida, version])

  function cancelar(turnoIds: string[]) {
    return resolver('Cancelaste', () => cancelarAfectados(idToken, negocioId, turnoIds, bajaDe))
  }

  function reasignar(turnoIds: string[]) {
    return resolver('Reasignaste', () =>
      reasignarTurnos(idToken, negocioId, turnoIds, destino || null),
    )
  }

  async function resolver(hecho: string, accion: () => Promise<ResultadoMasivo>) {
    setError(null)
    setAviso(null)
    setEnviando(true)
    try {
      const resultado = await accion()
      const cantidad = resultado.resueltos.length
      setSinResolver(resultado.sinResolver)
      const pendientes = resultado.sinResolver.length
      setAviso(
        [
          cantidad > 0 && `${hecho} ${cantidad === 1 ? '1 turno' : `${cantidad} turnos`}.`,
          pendientes > 0 &&
            `${pendientes === 1 ? 'Queda 1' : `Quedan ${pendientes}`} sin resolver: abajo está el motivo.`,
        ]
          .filter(Boolean)
          .join(' '),
      )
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
  const equipo = datos?.equipo
  const destinos = equipo?.profesionales.filter((p) => p.id !== bajaDe) ?? []
  // En un cierre no hay a quién reasignar: se mueven o se cancelan.
  const reasignables = turnos.filter((turno) => turno.motivo !== 'CIERRE')
  const puedeReasignar =
    !equipo?.agendaPropia && destinos.length > (bajaDe ? 0 : 1) && reasignables.length > 0
  const deQuien = equipo?.profesionales.find((p) => p.id === bajaDe)?.nombre

  return (
    <section>
      <h2>{deQuien ? `Turnos futuros de ${deQuien}` : 'Turnos a resolver'}</h2>
      <p>
        {bajaDe ? (
          <Link to={`/negocios/${negocioId}/empleados`}>Volver a empleados</Link>
        ) : (
          <Link to={`/negocios/${negocioId}/agenda`}>Volver a la agenda</Link>
        )}
      </p>
      <p className="detalle">
        {bajaDe
          ? 'Reasignalos o cancelalos para poder dejar de ofrecer a esta persona.'
          : 'Quedaron dentro de un cierre o de una ausencia.'}{' '}
        Si el cliente tiene Telegram vinculado, le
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
            setAviso(
              `El turno quedó para el ${fechaLarga(guardado.fecha)}, ${guardado.horaInicio}, con ${guardado.profesional.nombre}.`,
            )
            setVersion((v) => v + 1)
          }}
        />
      )}

      {!editando && puedeReasignar && (
        <label className="filtro-agenda">
          Reasignar a
          <select value={destino} onChange={(e) => setDestino(e.target.value)}>
            <option value="">Cualquiera que pueda</option>
            {destinos.map((profesional) => (
              <option key={profesional.id} value={profesional.id}>
                {profesional.nombre}
              </option>
            ))}
          </select>
        </label>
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
            <>
              {puedeReasignar && reasignables.length > 1 && (
                <button
                  disabled={enviando}
                  onClick={() => void reasignar(reasignables.map((t) => t.id))}
                >
                  {enviando ? 'Reasignando…' : 'Reasignar todos'}
                </button>
              )}
              <button disabled={enviando} onClick={() => setACancelar('todos')}>
                Cancelar todos
              </button>
            </>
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
                {puedeReasignar && turno.motivo !== 'CIERRE' && (
                  <button disabled={enviando} onClick={() => void reasignar([turno.id])}>
                    Reasignar
                  </button>
                )}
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
