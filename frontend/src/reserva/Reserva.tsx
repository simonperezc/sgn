import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { fechaLarga, hoy, sumarDias } from '../agenda/fechas'
import {
  NegocioNoEncontradoError,
  obtenerDisponibilidad,
  obtenerNegocioPublico,
  reservar,
  ReservaRechazadaError,
  urlFotoPublica,
  type Disponibilidad,
  type MetodoPago,
  type NegocioPublico,
  type PoliticaCliente,
  type ReservaCreada,
} from './api'
import { duracion, precio } from './formato'
import PasoDatos, { type DatosCliente, type ErroresDatos } from './PasoDatos'
import PasoPago from './PasoPago'
import '../negocios/negocios.css'
import './reserva.css'
import VincularTelegram from './VincularTelegram'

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

type Paso = 1 | 2 | 3 | 'confirmada' | 'rechazada' | 'redirigiendo'

const DATOS_VACIOS: DatosCliente = { nombre: '', telefono: '', nota: '' }

/**
 * Formulario público de reserva (CU 7 y CU 8), sin cuenta, en 3 pasos (RNF-19):
 * (1) servicio, profesional, fecha y horario; (2) datos, nota y cláusula; (3) forma de pago.
 */
export default function Reserva() {
  const { negocioId = '' } = useParams()
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' })
  const [servicioId, setServicioId] = useState<string | null>(null)
  /** Nulo: "Cualquiera" (RF-104). */
  const [profesionalId, setProfesionalId] = useState<string | null>(null)
  const [fecha, setFecha] = useState(hoy)
  const [horario, setHorario] = useState<string | null>(null)
  const [horarios, setHorarios] = useState<Horarios | null>(null)
  const [paso, setPaso] = useState<Paso>(1)
  const [datos, setDatos] = useState<DatosCliente>(DATOS_VACIOS)
  const [erroresDatos, setErroresDatos] = useState<ErroresDatos>({})
  const [politica, setPolitica] = useState<PoliticaCliente | null>(null)
  const [metodo, setMetodo] = useState<MetodoPago>('EFECTIVO')
  const [enviando, setEnviando] = useState(false)
  const [errorPago, setErrorPago] = useState<string | null>(null)
  /** Aviso del paso 1, por ejemplo si el horario elegido se ocupó (CU 7, 4a). */
  const [aviso, setAviso] = useState<string | null>(null)
  const [reserva, setReserva] = useState<ReservaCreada | null>(null)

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

  const clave = servicioId ? `${servicioId}|${profesionalId ?? ''}|${fecha}` : null

  useEffect(() => {
    if (!servicioId || !clave) return
    let cancelado = false
    obtenerDisponibilidad(negocioId, servicioId, fecha, profesionalId ?? undefined)
      .then((datos) => {
        if (!cancelado) setHorarios({ clave, datos })
      })
      .catch((error: unknown) => {
        if (!cancelado) setHorarios({ clave, error: (error as Error).message })
      })
    return () => {
      cancelado = true
    }
  }, [negocioId, servicioId, profesionalId, fecha, clave])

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
  // Con uno solo no se pregunta (CP-S6-78).
  const eligeProfesional = servicio !== null && servicio.profesionales.length > 1
  const profesional = servicio?.profesionales.find((p) => p.id === profesionalId) ?? null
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

  if (paso === 'confirmada' && reserva) {
    return (
      <main className="area reserva">
        {cabecera}
        <h2>¡Listo! Tu turno quedó reservado</h2>
        <ResumenReserva
          fecha={reserva.fecha}
          horario={reserva.horaInicio}
          servicio={reserva.servicio}
          profesional={reserva.profesional}
        />
        {reserva.metodoPago === 'EFECTIVO' && <p>El pago se hace en efectivo al llegar.</p>}
        <VincularTelegram negocioId={negocio.id} />
        <p>
          Si necesitás cambiar o cancelar el turno, comunicate con el negocio
          {negocio.contacto ? `: ${negocio.contacto}` : '.'}
        </p>
      </main>
    )
  }

  if (paso === 'rechazada') {
    // CP-S4-22: sin consentimiento la reserva se interrumpe y no se envía nada (RF-79).
    return (
      <main className="area reserva">
        {cabecera}
        <p role="alert" className="aviso">
          Sin aceptar la cláusula de consentimiento no podemos tomar tu reserva. No se guardó
          ningún dato tuyo.
        </p>
        <div className="acciones">
          <button onClick={() => setPaso(2)}>Revisar la cláusula</button>
        </div>
      </main>
    )
  }

  async function confirmar() {
    if (!servicio || !horario || !politica) return
    setEnviando(true)
    setErrorPago(null)
    try {
      const creada = await reservar(negocio.id, {
        servicioId: servicio.id,
        profesionalId: profesionalId ?? undefined,
        fecha,
        horaInicio: horario,
        nombre: datos.nombre.trim(),
        telefono: datos.telefono.trim(),
        nota: datos.nota.trim() === '' ? undefined : datos.nota.trim(),
        politicaId: politica.id,
        metodoPago: metodo,
      })
      if (creada.urlPago) {
        // CU 8 (paso 2): el cliente paga en el checkout de Mercado Pago y vuelve
        // a la página de resultado, que consulta el estado de la reserva.
        setPaso('redirigiendo')
        window.location.assign(creada.urlPago)
        return
      }
      setReserva(creada)
      setPaso('confirmada')
    } catch (error) {
      if (!(error instanceof ReservaRechazadaError)) {
        setErrorPago((error as Error).message)
      } else if (error.motivo === 'PAGO_EN_LINEA_NO_DISPONIBLE') {
        // CP-S4-37: se informa sin detalles técnicos y se ofrece efectivo.
        setMetodo('EFECTIVO')
        setErrorPago(error.message)
      } else if (error.motivo === 'HORARIO_NO_DISPONIBLE') {
        // CU 7 (4a): vuelve al paso 1 con la lista de horarios actualizada.
        if (clave && error.horarios) {
          setHorarios({ clave, datos: { fecha, atiende: true, horarios: error.horarios } })
        }
        setHorario(null)
        setAviso(error.message)
        setPaso(1)
      } else if (error.motivo === 'PROFESIONAL_NO_DISPONIBLE') {
        // El elegido dejó de atender: vuelve al paso 1 con las opciones actualizadas.
        const actualizado = await obtenerNegocioPublico(negocio.id).catch(() => negocio)
        setCarga({ estado: 'listo', negocio: actualizado })
        setProfesionalId(null)
        setHorario(null)
        setAviso(error.message)
        setPaso(1)
      } else if (error.campos.some((c) => ['servicioId', 'fecha', 'horaInicio'].includes(c.campo))) {
        setHorario(null)
        setAviso(error.campos[0].mensaje)
        setPaso(1)
      } else if (error.campos.length > 0) {
        setErroresDatos(Object.fromEntries(error.campos.map((c) => [c.campo, c.mensaje])))
        setPaso(2)
      } else {
        setErrorPago(error.message)
      }
    } finally {
      setEnviando(false)
    }
  }

  if (paso === 'redirigiendo') {
    return (
      <main className="area reserva">
        {cabecera}
        <p role="status">Te estamos llevando a Mercado Pago para pagar…</p>
      </main>
    )
  }

  // En línea solo si Mercado Pago está configurado y el servicio tiene precio.
  const enLineaPosible = negocio.pagoEnLinea && Number(servicio?.precio) > 0

  if ((paso === 2 || paso === 3) && servicio && horario) {
    const resumen = (
      <ResumenReserva
        fecha={fecha}
        horario={horario}
        servicio={servicio.nombre}
        profesional={profesional?.nombre ?? null}
      />
    )
    return (
      <main className="area reserva">
        {cabecera}
        <p className="paso">Paso {paso} de 3</p>
        {resumen}
        {paso === 2 ? (
          <PasoDatos
            negocioId={negocio.id}
            datos={datos}
            errores={erroresDatos}
            onCambiar={setDatos}
            onErrores={setErroresDatos}
            onVolver={() => setPaso(1)}
            onAceptar={(aceptada) => {
              setPolitica(aceptada)
              setMetodo(enLineaPosible ? metodo : 'EFECTIVO')
              setErrorPago(null)
              setPaso(3)
            }}
            onRechazar={() => {
              setPolitica(null)
              setPaso('rechazada')
            }}
          />
        ) : (
          <PasoPago
            pagoEnLinea={enLineaPosible}
            motivoSinEnLinea={
              negocio.pagoEnLinea
                ? 'Este servicio no tiene precio para pagar en línea.'
                : 'No disponible por el momento.'
            }
            metodo={metodo}
            precio={precio(servicio.precio)}
            enviando={enviando}
            error={errorPago}
            onMetodo={setMetodo}
            onVolver={() => setPaso(2)}
            onConfirmar={() => void confirmar()}
          />
        )}
      </main>
    )
  }

  return (
    <main className="area reserva">
      {cabecera}
      <p className="paso">Paso 1 de 3</p>
      {aviso && (
        <p role="alert" className="aviso">
          {aviso}
        </p>
      )}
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
                    setProfesionalId(null)
                    setHorario(null)
                    setAviso(null)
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

        {servicio && eligeProfesional && (
          <label>
            ¿Con quién querés atenderte?
            <select
              value={profesionalId ?? ''}
              onChange={(e) => {
                setProfesionalId(e.target.value || null)
                setHorario(null)
                setAviso(null)
              }}
            >
              <option value="">Cualquiera</option>
              {servicio.profesionales.map((opcion) => (
                <option key={opcion.id} value={opcion.id}>
                  {opcion.nombre}
                </option>
              ))}
            </select>
          </label>
        )}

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
                setAviso(null)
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
                {profesional
                  ? `${profesional.nombre} no atiende ese día. Elegí otra fecha u otra persona.`
                  : 'Ese día no se atiende. Elegí otra fecha.'}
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
                    onClick={() => {
                      setHorario(hora)
                      setAviso(null)
                    }}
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
  profesional,
  fecha,
  horario,
}: {
  servicio: string
  profesional: string | null
  fecha: string
  horario: string
}) {
  return (
    <p className="aviso">
      {servicio}
      {profesional && ` con ${profesional}`}: {fechaLarga(fecha)}, {horario} h
    </p>
  )
}
