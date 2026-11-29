import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { fechaLarga, hoy, sumarDias } from '../agenda/fechas'
import {
  NegocioNoEncontradoError,
  obtenerDisponibilidad,
  obtenerNegocioPublico,
  urlFotoPublica,
  type Disponibilidad,
  type NegocioPublico,
} from './api'
import { duracion, precio } from './formato'
import '../negocios/negocios.css'
import './reserva.css'

/** Se puede reservar hasta 60 días hacia adelante (igual que el backend). */
const HORIZONTE_DIAS = 60

type Carga =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'listo'; negocio: NegocioPublico }

/** Horarios de una combinación servicio + fecha, o el error al pedirlos. */
type Horarios = { clave: string } & (
  | { datos: Disponibilidad; error?: undefined }
  | { error: string; datos?: undefined }
)

/**
 * Formulario público de reserva (CU 7), sin cuenta. Paso 1 de 3: servicio,
 * fecha y horario (RF-27 a RF-29).
 */
export default function Reserva() {
  const { negocioId = '' } = useParams()
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' })
  const [servicioId, setServicioId] = useState<string | null>(null)
  const [fecha, setFecha] = useState(hoy)
  const [horario, setHorario] = useState<string | null>(null)
  const [horarios, setHorarios] = useState<Horarios | null>(null)
  const [paso, setPaso] = useState<1 | 2>(1)

  useEffect(() => {
    let cancelado = false
    obtenerNegocioPublico(negocioId)
      .then((negocio) => {
        if (!cancelado) setCarga({ estado: 'listo', negocio })
      })
      .catch((error: unknown) => {
        if (cancelado) return
        setCarga({
          estado: 'error',
          mensaje:
            error instanceof NegocioNoEncontradoError
              ? 'No encontramos el negocio. Revisá el enlace que te compartieron.'
              : (error as Error).message,
        })
      })
    return () => {
      cancelado = true
    }
  }, [negocioId])

  const clave = servicioId ? `${servicioId}|${fecha}` : null

  useEffect(() => {
    if (!servicioId || !clave) return
    let cancelado = false
    obtenerDisponibilidad(negocioId, servicioId, fecha)
      .then((datos) => {
        if (!cancelado) setHorarios({ clave, datos })
      })
      .catch((error: unknown) => {
        if (!cancelado) setHorarios({ clave, error: (error as Error).message })
      })
    return () => {
      cancelado = true
    }
  }, [negocioId, servicioId, fecha, clave])

  if (carga.estado === 'cargando') {
    return (
      <main className="area reserva">
        <p>Cargando…</p>
      </main>
    )
  }
  if (carga.estado === 'error') {
    return (
      <main className="area reserva">
        <h1>Reservar un turno</h1>
        <p role="alert">{carga.mensaje}</p>
      </main>
    )
  }

  const { negocio } = carga
  const servicio = negocio.servicios.find((s) => s.id === servicioId) ?? null
  const actuales = horarios && horarios.clave === clave ? horarios : null

  const cabecera = (
    <header className="reserva-cabecera">
      {negocio.tieneFoto && (
        <img className="foto-negocio" src={urlFotoPublica(negocio.id)} alt="" />
      )}
      <h1>{negocio.nombre}</h1>
      {negocio.direccion && <p>{negocio.direccion}</p>}
    </header>
  )

  if (negocio.servicios.length === 0) {
    // CP-S4-04: sin servicios no se puede continuar.
    return (
      <main className="area reserva">
        {cabecera}
        <p role="alert" className="aviso">
          Por el momento este negocio no tiene servicios disponibles para reservar.
        </p>
      </main>
    )
  }

  if (paso === 2 && servicio && horario) {
    return (
      <main className="area reserva">
        {cabecera}
        <p className="paso">Paso 2 de 3</p>
        <ResumenReserva fecha={fecha} horario={horario} servicio={servicio.nombre} />
        <p>En la próxima entrega se completan tus datos y la confirmación.</p>
        <div className="acciones">
          <button onClick={() => setPaso(1)}>Volver</button>
        </div>
      </main>
    )
  }

  return (
    <main className="area reserva">
      {cabecera}
      <p className="paso">Paso 1 de 3</p>
      <div className="formulario">
        <fieldset>
          <legend>Elegí el servicio</legend>
          <div className="opciones-servicio">
            {negocio.servicios.map((opcion) => (
              <label key={opcion.id} className="opcion-servicio">
                <input
                  type="radio"
                  name="servicio"
                  checked={opcion.id === servicioId}
                  onChange={() => {
                    setServicioId(opcion.id)
                    setHorario(null)
                  }}
                />
                <span>
                  <strong>{opcion.nombre}</strong>
                  <span className="detalle">
                    {[duracion(opcion.duracionMin), precio(opcion.precio)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {servicio && (
          <label>
            Fecha
            <input
              type="date"
              value={fecha}
              min={hoy()}
              max={sumarDias(hoy(), HORIZONTE_DIAS)}
              onChange={(e) => {
                setFecha(e.target.value)
                setHorario(null)
              }}
            />
          </label>
        )}

        {servicio && fecha && (
          <fieldset>
            <legend>Horarios disponibles: {fechaLarga(fecha)}</legend>
            {!actuales && <p>Buscando horarios…</p>}
            {actuales?.error && (
              <p role="alert" className="error">
                {actuales.error}
              </p>
            )}
            {actuales?.datos && !actuales.datos.atiende && (
              <p role="alert" className="aviso">
                El negocio no atiende ese día. Elegí otra fecha.
              </p>
            )}
            {actuales?.datos?.atiende && actuales.datos.horarios.length === 0 && (
              <p role="alert" className="aviso">
                No quedan horarios disponibles para esa fecha. Elegí otra fecha.
              </p>
            )}
            {actuales?.datos && actuales.datos.horarios.length > 0 && (
              <div className="horarios">
                {actuales.datos.horarios.map((hora) => (
                  <button
                    key={hora}
                    type="button"
                    aria-pressed={hora === horario}
                    className={hora === horario ? 'elegido' : undefined}
                    onClick={() => setHorario(hora)}
                  >
                    {hora}
                  </button>
                ))}
              </div>
            )}
          </fieldset>
        )}

        <div className="acciones">
          <button type="button" disabled={!servicio || !horario} onClick={() => setPaso(2)}>
            Continuar
          </button>
        </div>
      </div>
    </main>
  )
}

function ResumenReserva({
  servicio,
  fecha,
  horario,
}: {
  servicio: string
  fecha: string
  horario: string
}) {
  return (
    <p className="aviso">
      {servicio}: {fechaLarga(fecha)}, {horario} h
    </p>
  )
}
