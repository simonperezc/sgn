import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { fechaLarga } from '../agenda/fechas'
import { obtenerEstadoReserva, obtenerNegocioPublico, type EstadoReserva } from './api'
import '../negocios/negocios.css'
import './reserva.css'
import VincularTelegram from './VincularTelegram'

/** Cada cuánto se vuelve a consultar mientras el pago está sin resultado. */
const INTERVALO_MS = 3000
/** Cuántas consultas automáticas antes de pedir que se actualice a mano. */
const MAX_CONSULTAS = 20

type Consulta =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'listo'; reserva: EstadoReserva }

/**
 * Página a la que vuelve el cliente desde Mercado Pago (CU 8, pasos 3 y 4).
 * No confirma nada por sí misma: muestra el estado que tiene el backend, que
 * lo actualiza con la notificación de Mercado Pago o consultando el pago.
 */
export default function ResultadoPago() {
  const { negocioId = '' } = useParams()
  const [parametros] = useSearchParams()
  const reservaId = parametros.get('reserva') ?? ''
  const idPagoMp = parametros.get('payment_id')
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'cargando' })
  const [nombreNegocio, setNombreNegocio] = useState<string | null>(null)
  /** Se agotaron las consultas automáticas y el pago sigue sin resultado. */
  const [agotado, setAgotado] = useState(false)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let cancelado = false
    obtenerNegocioPublico(negocioId)
      .then((negocio) => {
        if (!cancelado) setNombreNegocio(negocio.nombre)
      })
      .catch(() => undefined)
    return () => {
      cancelado = true
    }
  }, [negocioId])

  useEffect(() => {
    let cancelado = false
    let temporizador: ReturnType<typeof setTimeout> | undefined
    let hechas = 0
    // Consulta enseguida y, mientras el pago siga sin resultado, cada 3 segundos.
    const pedir = async () => {
      try {
        const reserva = await obtenerEstadoReserva(negocioId, reservaId, idPagoMp)
        if (cancelado) return
        setConsulta({ estado: 'listo', reserva })
        hechas++
        if (reserva.estado === 'PENDIENTE') {
          if (hechas < MAX_CONSULTAS) {
            temporizador = setTimeout(() => void pedir(), INTERVALO_MS)
          } else {
            setAgotado(true)
          }
        }
      } catch (error) {
        if (!cancelado) setConsulta({ estado: 'error', mensaje: (error as Error).message })
      }
    }
    void pedir()
    return () => {
      cancelado = true
      clearTimeout(temporizador)
    }
  }, [negocioId, reservaId, idPagoMp, intento])

  const volver = (
    <div className="acciones">
      <Link to={`/reservar/${negocioId}`}>Volver a reservar</Link>
    </div>
  )

  let contenido
  if (consulta.estado === 'cargando') {
    contenido = <p role="status">Consultando el estado de tu pago…</p>
  } else if (consulta.estado === 'error') {
    contenido = (
      <>
        <p role="alert" className="error">
          {consulta.mensaje === 'No encontramos la reserva'
            ? 'No encontramos tu reserva. Revisá el enlace o comunicate con el negocio.'
            : consulta.mensaje}
        </p>
        {volver}
      </>
    )
  } else {
    const { reserva } = consulta
    const resumen = (
      <p className="aviso">
        {reserva.servicio}
        {reserva.profesional && ` con ${reserva.profesional}`}: {fechaLarga(reserva.fecha)}, {reserva.horaInicio} h
      </p>
    )
    if (reserva.estado === 'CONFIRMADA') {
      contenido = (
        <>
          <h2>¡Listo! Tu pago se aprobó y tu turno quedó confirmado</h2>
          {resumen}
          <VincularTelegram negocioId={negocioId} />
        </>
      )
    } else if (reserva.estado === 'PENDIENTE') {
      contenido = (
        <>
          <h2>Estamos esperando la confirmación del pago</h2>
          {resumen}
          <p role="status">
            {agotado
              ? 'Mercado Pago todavía no nos confirmó el pago. Probá actualizar en unos minutos.'
              : 'Esto puede tardar unos segundos…'}
          </p>
          {agotado && (
            <div className="acciones">
              <button
                onClick={() => {
                  setAgotado(false)
                  setIntento((n) => n + 1)
                }}
              >
                Actualizar
              </button>
            </div>
          )}
        </>
      )
    } else {
      // CP-S4-33 y CP-S4-34: rechazado, cancelado o vencido.
      contenido = (
        <>
          <h2>El pago no se completó</h2>
          {resumen}
          <p role="alert">
            Tu turno no quedó reservado y el horario se liberó. Si querés, podés reservar de nuevo
            y pagar en línea o en efectivo.
          </p>
          {volver}
        </>
      )
    }
  }

  return (
    <main className="area reserva">
      <header className="reserva-cabecera">
        <h1>{nombreNegocio ?? 'Tu reserva'}</h1>
      </header>
      {contenido}
    </main>
  )
}
