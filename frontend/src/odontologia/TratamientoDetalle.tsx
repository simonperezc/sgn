import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  listarProfesionalesAgenda,
  NOMBRE_RESULTADO,
  type ProfesionalesAgenda,
} from '../agenda/api'
import { fechaLarga, hoy } from '../agenda/fechas'
import TurnoForm from '../agenda/TurnoForm'
import { SesionVencidaError } from '../auth/api'
import { listarServicios, OperacionRechazadaError, type Servicio } from '../negocios/api'
import { NOMBRE_ESTADO, operacionesDeTratamiento, type Sesion, type Tratamiento } from './api'
import { leerErrores } from './errores'
import PresupuestoDelTratamiento from './PresupuestoDelTratamiento'
import TratamientoForm from './TratamientoForm'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
  /** Dar turnos necesita el panel de agenda. */
  puedeAgendar: boolean
  /** Tiene el panel de presupuestos (CU 15). */
  verPresupuesto: boolean
}

type Modo = 'agendar' | 'vincular' | 'editar' | 'cancelar' | null

const cuando = (sesion: Sesion) => `${fechaLarga(sesion.fecha)}, ${sesion.horaInicio}`

function estadoDe(sesion: Sesion): string {
  if (sesion.estado === 'CANCELADO') return 'Cancelado'
  if (sesion.resultado) return NOMBRE_RESULTADO[sesion.resultado]
  return sesion.estado === 'PENDIENTE_PAGO' ? 'Pendiente de pago' : 'Sin cerrar'
}

/** Ficha de un tratamiento: avance y sesiones (CU 14, pasos 6 a 8; RF-59 y RF-60). */
export default function TratamientoDetalle({
  idToken,
  negocioId,
  onSesionVencida,
  puedeAgendar,
  verPresupuesto,
}: Props) {
  const { tratamientoId = '' } = useParams()
  const api = useMemo(
    () => operacionesDeTratamiento(idToken, negocioId, tratamientoId),
    [idToken, negocioId, tratamientoId],
  )
  const [tratamiento, setTratamiento] = useState<Tratamiento | null>(null)
  const [disponibles, setDisponibles] = useState<Sesion[]>([])
  const [agenda, setAgenda] = useState<{
    servicios: Servicio[]
    equipo: ProfesionalesAgenda
  } | null>(null)
  const [modo, setModo] = useState<Modo>(null)
  const [elegido, setElegido] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let cancelado = false
    api
      .obtener()
      .then((datos) => {
        if (!cancelado) setTratamiento(datos)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else if (
          causa instanceof OperacionRechazadaError &&
          (causa.status === 404 || causa.status === 400)
        )
          setError('No encontramos ese tratamiento.')
        else setError('No pudimos cargar el tratamiento. Probá de nuevo en unos minutos.')
      })
    return () => {
      cancelado = true
    }
  }, [api, onSesionVencida])

  async function intentar(accion: () => Promise<void>) {
    setError(null)
    setOcupado(true)
    try {
      await accion()
    } catch (causa) {
      const leidos = leerErrores(causa)
      if (leidos) setError(leidos.general ?? Object.values(leidos)[0] ?? null)
      else onSesionVencida()
    } finally {
      setOcupado(false)
    }
  }

  /** Aplica un cambio y muestra el tratamiento actualizado. */
  const aplicar = (cambio: () => Promise<Tratamiento>) =>
    intentar(async () => {
      setTratamiento(await cambio())
      setModo(null)
    })

  const abrirVincular = () =>
    intentar(async () => {
      setDisponibles(await api.turnosDisponibles())
      setElegido('')
      setModo('vincular')
    })

  const abrirAgendar = () =>
    intentar(async () => {
      const [servicios, equipo] = await Promise.all([
        listarServicios(idToken, negocioId),
        listarProfesionalesAgenda(idToken, negocioId),
      ])
      setAgenda({ servicios, equipo })
      setModo('agendar')
    })

  if (!tratamiento) {
    return (
      <section>
        {error ? <p role="alert">{error}</p> : <p>Cargando el tratamiento…</p>}
        <p>
          <Link to={`/negocios/${negocioId}/tratamientos`}>Volver a tratamientos</Link>
        </p>
      </section>
    )
  }

  const { paciente, sesiones, sesionesPorAgendar, estado } = tratamiento

  return (
    <section>
      <h2>{tratamiento.nombre}</h2>
      <p>
        Paciente:{' '}
        <Link to={`/negocios/${negocioId}/tratamientos/pacientes/${paciente.id}`}>
          {paciente.nombre}
        </Link>
      </p>
      <p>
        Avance: <strong>{tratamiento.avance}</strong> · {NOMBRE_ESTADO[estado]}
      </p>

      <h3>Sesiones</h3>
      {sesiones.length === 0 && <p>Todavía no hay turnos vinculados.</p>}
      <ul className="lista">
        {sesiones.map((sesion) => (
          <li key={sesion.turnoId}>
            <span>
              <strong>{cuando(sesion)}</strong> · {sesion.servicio} con {sesion.profesional}
              <br />
              {estadoDe(sesion)}
            </span>
            <span className="acciones">
              <button
                disabled={ocupado}
                onClick={() => void aplicar(() => api.desvincular(sesion.turnoId))}
              >
                Desvincular
              </button>
            </span>
          </li>
        ))}
      </ul>

      {error && <p role="alert" className="error">{error}</p>}

      {modo === null && (
        <p className="acciones">
          {sesionesPorAgendar > 0 && puedeAgendar && (
            <button disabled={ocupado} onClick={() => void abrirAgendar()}>
              Agendar turno
            </button>
          )}
          {sesionesPorAgendar > 0 && (
            <button disabled={ocupado} onClick={() => void abrirVincular()}>
              Vincular un turno existente
            </button>
          )}
          <button disabled={ocupado} onClick={() => setModo('editar')}>
            Editar tratamiento
          </button>
          {estado === 'EN_CURSO' && (
            <button disabled={ocupado} onClick={() => setModo('cancelar')}>
              Cancelar tratamiento
            </button>
          )}
          {estado === 'CANCELADO' && (
            <button
              disabled={ocupado}
              onClick={() => void aplicar(() => api.actualizar({ cancelado: false }))}
            >
              Retomar tratamiento
            </button>
          )}
        </p>
      )}

      {modo === 'agendar' && agenda && (
        <TurnoForm
          idToken={idToken}
          negocioId={negocioId}
          servicios={agenda.servicios}
          equipo={agenda.equipo}
          profesionalInicial=""
          fechaInicial={hoy()}
          cliente={paciente}
          crear={api.agendar}
          onGuardado={() => void aplicar(api.obtener)}
          onCerrar={() => setModo(null)}
          onSesionVencida={onSesionVencida}
        />
      )}

      {modo === 'vincular' && (
        <div className="formulario">
          <h4>Vincular un turno existente</h4>
          {disponibles.length === 0 ? (
            <p>{paciente.nombre} no tiene turnos para vincular.</p>
          ) : (
            <label>
              Turno
              <select value={elegido} onChange={(e) => setElegido(e.target.value)}>
                <option value="">Elegí un turno</option>
                {disponibles.map((turno) => (
                  <option key={turno.turnoId} value={turno.turnoId}>
                    {cuando(turno)} · {turno.servicio} ({estadoDe(turno)})
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="acciones">
            {disponibles.length > 0 && (
              <button
                disabled={!elegido || ocupado}
                onClick={() => void aplicar(() => api.vincular(elegido))}
              >
                Vincular
              </button>
            )}
            <button onClick={() => setModo(null)}>Descartar</button>
          </div>
        </div>
      )}

      {modo === 'editar' && (
        <TratamientoForm
          titulo="Editar tratamiento"
          nombreInicial={tratamiento.nombre}
          sesionesIniciales={tratamiento.sesionesPlanificadas}
          guardar={async (datos) => {
            setTratamiento(await api.actualizar(datos))
            setModo(null)
          }}
          onCerrar={() => setModo(null)}
          onSesionVencida={onSesionVencida}
        />
      )}

      {modo === 'cancelar' && (
        <p className="acciones">
          ¿Cancelar el tratamiento? Los turnos ya agendados siguen en la agenda.
          <button
            disabled={ocupado}
            onClick={() => void aplicar(() => api.actualizar({ cancelado: true }))}
          >
            Sí, cancelar
          </button>
          <button onClick={() => setModo(null)}>No</button>
        </p>
      )}

      {verPresupuesto && (
        <PresupuestoDelTratamiento
          key={tratamiento.id}
          idToken={idToken}
          negocioId={negocioId}
          tratamientoId={tratamiento.id}
          onCambio={() => void intentar(async () => setTratamiento(await api.obtener()))}
          onSesionVencida={onSesionVencida}
        />
      )}
    </section>
  )
}
