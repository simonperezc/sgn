import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import {
  listarProfesionalesAgenda,
  listarTurnosAResolver,
  type ProfesionalesAgenda,
} from '../agenda/api'
import { fechaLarga, hoy } from '../agenda/fechas'
import { SesionVencidaError } from '../auth/api'
import { DatosInvalidosError, OperacionRechazadaError } from '../negocios/api'
import type { Errores } from '../negocios/validacion'
import {
  listarBloqueos,
  quitarBloqueo,
  registrarAusencia,
  registrarCierre,
  type Ausencia,
  type Bloqueos as DatosBloqueos,
} from './api'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
}

const ERROR_GENERAL = 'No pudimos completar la operación. Probá de nuevo en unos minutos.'

/** Quién deja de atender: todo el negocio o un profesional. */
const TODO_EL_NEGOCIO = ''

function periodo(desde: string, hasta: string): string {
  return desde === hasta ? fechaLarga(desde) : `Del ${fechaLarga(desde)} al ${fechaLarga(hasta)}`
}

function detalleAusencia({ desde, hasta, horaInicio, horaFin }: Ausencia): string {
  const horas = horaInicio && horaFin ? `, de ${horaInicio} a ${horaFin}` : ''
  return `${periodo(desde, hasta)}${horas}`
}

/** Cierres del negocio y ausencias de profesionales (CU 25, RF-106). Solo el dueño. */
export default function Bloqueos({ idToken, negocioId, onSesionVencida }: Props) {
  const [bloqueos, setBloqueos] = useState<DatosBloqueos | null>(null)
  const [equipo, setEquipo] = useState<ProfesionalesAgenda | null>(null)
  const [afectados, setAfectados] = useState(0)
  const [quien, setQuien] = useState(TODO_EL_NEGOCIO)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [porHoras, setPorHoras] = useState(false)
  const [horaInicio, setHoraInicio] = useState('')
  const [horaFin, setHoraFin] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [errores, setErrores] = useState<Errores>({})
  const [aviso, setAviso] = useState<string | null>(null)
  const [aQuitar, setAQuitar] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelado = false
    Promise.all([
      listarBloqueos(idToken, negocioId),
      listarProfesionalesAgenda(idToken, negocioId),
      listarTurnosAResolver(idToken, negocioId),
    ])
      .then(([losBloqueos, elEquipo, turnos]) => {
        if (cancelado) return
        setBloqueos(losBloqueos)
        setEquipo(elEquipo)
        setAfectados(turnos.length)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else setErrores({ general: ERROR_GENERAL })
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, onSesionVencida, version])

  function mostrarError(causa: unknown) {
    if (causa instanceof SesionVencidaError) onSesionVencida()
    else if (causa instanceof DatosInvalidosError)
      setErrores(Object.fromEntries(causa.campos.map((c) => [c.campo, c.mensaje])))
    else if (causa instanceof OperacionRechazadaError) setErrores({ general: causa.message })
    else setErrores({ general: ERROR_GENERAL })
  }

  const esCierre = quien === TODO_EL_NEGOCIO
  const conHoras = !esCierre && porHoras

  async function guardar(evento: FormEvent) {
    evento.preventDefault()
    setErrores({})
    setAviso(null)
    try {
      // Por horas es un solo día.
      const dias = { desde, hasta: conHoras ? desde : hasta || desde }
      if (esCierre) {
        await registrarCierre(idToken, negocioId, { ...dias, descripcion })
      } else {
        await registrarAusencia(idToken, negocioId, {
          ...dias,
          profesionalId: quien,
          ...(conHoras ? { horaInicio, horaFin } : {}),
        })
      }
      setDesde('')
      setHasta('')
      setHoraInicio('')
      setHoraFin('')
      setDescripcion('')
      setAviso('Guardado. Esos horarios ya no se ofrecen a tus clientes.')
      setVersion((v) => v + 1)
    } catch (causa) {
      mostrarError(causa)
    }
  }

  async function quitar(tipo: 'cierres' | 'ausencias', id: string) {
    setErrores({})
    setAviso(null)
    try {
      await quitarBloqueo(idToken, negocioId, tipo, id)
      setAQuitar(null)
      setAviso('Listo. Esos horarios se vuelven a ofrecer.')
      setVersion((v) => v + 1)
    } catch (causa) {
      mostrarError(causa)
    }
  }

  const acciones = (tipo: 'cierres' | 'ausencias', id: string) =>
    aQuitar === id ? (
      <span className="acciones">
        ¿Quitarlo?
        <button onClick={() => void quitar(tipo, id)}>Sí, quitar</button>
        <button onClick={() => setAQuitar(null)}>No</button>
      </span>
    ) : (
      <span className="acciones">
        <button onClick={() => setAQuitar(id)}>Quitar</button>
      </span>
    )

  return (
    <section>
      <h2>Cierres y ausencias</h2>
      <p>
        <Link to={`/negocios/${negocioId}/agenda`}>Volver a la agenda</Link>
      </p>
      {aviso && (
        <p role="status" className="aviso">
          {aviso}
        </p>
      )}
      {afectados > 0 && (
        <p className="aviso">
          <Link to={`/negocios/${negocioId}/turnos-a-resolver`}>
            {afectados === 1
              ? 'Hay 1 turno agendado para resolver'
              : `Hay ${afectados} turnos agendados para resolver`}
          </Link>
        </p>
      )}

      <form className="formulario" onSubmit={(e) => void guardar(e)} noValidate>
        <h3>Registrar un período sin atención</h3>
        <label>
          Quién no atiende
          <select value={quien} onChange={(e) => setQuien(e.target.value)}>
            <option value={TODO_EL_NEGOCIO}>Todo el negocio (cierre)</option>
            {equipo?.profesionales.map((profesional) => (
              <option key={profesional.id} value={profesional.id}>
                {profesional.nombre}
              </option>
            ))}
          </select>
          {errores.profesionalId && (
            <span role="alert" className="error">{errores.profesionalId}</span>
          )}
        </label>
        {!esCierre && (
          <label className="opcion-panel">
            <input
              type="checkbox"
              checked={porHoras}
              onChange={(e) => setPorHoras(e.target.checked)}
            />
            Solo unas horas de un día
          </label>
        )}
        <label>
          {conHoras ? 'Día' : 'Primer día'}
          <input
            type="date"
            min={hoy()}
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
          />
          {errores.desde && <span role="alert" className="error">{errores.desde}</span>}
        </label>
        {conHoras ? (
          <>
            <label>
              Desde las
              <input
                type="time"
                value={horaInicio}
                onChange={(e) => setHoraInicio(e.target.value)}
              />
              {errores.horaInicio && (
                <span role="alert" className="error">{errores.horaInicio}</span>
              )}
            </label>
            <label>
              Hasta las
              <input type="time" value={horaFin} onChange={(e) => setHoraFin(e.target.value)} />
              {errores.horaFin && <span role="alert" className="error">{errores.horaFin}</span>}
            </label>
          </>
        ) : (
          <label>
            Último día (vacío si es uno solo)
            <input
              type="date"
              min={desde || hoy()}
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
            />
          </label>
        )}
        {errores.hasta && <span role="alert" className="error">{errores.hasta}</span>}
        {esCierre && (
          <label>
            Descripción (opcional)
            <input
              maxLength={100}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
            />
            <span className="detalle">Solo la ves vos, por ejemplo «Vacaciones».</span>
            {errores.descripcion && (
              <span role="alert" className="error">{errores.descripcion}</span>
            )}
          </label>
        )}
        {errores.general && <span role="alert" className="error">{errores.general}</span>}
        <div className="acciones">
          <button type="submit">Guardar</button>
        </div>
      </form>

      {bloqueos && bloqueos.cierres.length + bloqueos.ausencias.length === 0 && (
        <p>No hay cierres ni ausencias próximas.</p>
      )}
      <ul className="lista">
        {bloqueos?.cierres.map((cierre) => (
          <li key={cierre.id}>
            <span>
              <strong>Negocio cerrado</strong>
              {cierre.descripcion && ` · ${cierre.descripcion}`}
              <span className="detalle-turno">{periodo(cierre.desde, cierre.hasta)}</span>
            </span>
            {acciones('cierres', cierre.id)}
          </li>
        ))}
        {bloqueos?.ausencias.map((ausencia) => (
          <li key={ausencia.id}>
            <span>
              <strong>{ausencia.profesional.nombre}</strong> · Ausencia
              <span className="detalle-turno">{detalleAusencia(ausencia)}</span>
            </span>
            {acciones('ausencias', ausencia.id)}
          </li>
        ))}
      </ul>
    </section>
  )
}
