import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { fechaLarga } from '../agenda/fechas'
import type { Errores } from '../negocios/validacion'
import { precio } from '../reserva/formato'
import {
  NOMBRE_ESTADO_PRESUPUESTO,
  operacionesDePresupuesto,
  type PresupuestoDeTratamiento,
} from './api'
import { leerErrores } from './errores'

interface Props {
  idToken: string
  negocioId: string
  tratamientoId: string
  /** Nombra el tratamiento y el paciente, fuera de su ficha. */
  conTitulo?: boolean
  /** Cambió el presupuesto: puede cambiar el estado del tratamiento. */
  onCambio?: () => void
  onSesionVencida: () => void
}

type Modo = 'monto' | 'aceptar' | 'rechazar' | 'pago' | null

/** Monto escrito ("1500" o "1500,50"); nulo si está vacío. */
const leerMonto = (texto: string) =>
  texto.trim() === '' ? null : Number(texto.replace(',', '.'))

/** Presupuesto de un tratamiento, su respuesta y los pagos parciales (CU 15). */
export default function PresupuestoDelTratamiento({
  idToken,
  negocioId,
  tratamientoId,
  conTitulo = false,
  onCambio,
  onSesionVencida,
}: Props) {
  const api = useMemo(
    () => operacionesDePresupuesto(idToken, negocioId, tratamientoId),
    [idToken, negocioId, tratamientoId],
  )
  const [datos, setDatos] = useState<PresupuestoDeTratamiento | null>(null)
  const [modo, setModo] = useState<Modo>(null)
  const [monto, setMonto] = useState('')
  const [aAnular, setAAnular] = useState<string | null>(null)
  const [errores, setErrores] = useState<Errores>({})
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let cancelado = false
    api
      .obtener()
      .then((leidos) => {
        if (!cancelado) setDatos(leidos)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        const leidos = leerErrores(causa)
        if (leidos) setErrores(leidos)
        else onSesionVencida()
      })
    return () => {
      cancelado = true
    }
  }, [api, onSesionVencida])

  function abrir(nuevo: Modo, montoInicial = '') {
    setErrores({})
    setAAnular(null)
    setMonto(montoInicial)
    setModo(nuevo)
  }

  async function guardar(cambio: () => Promise<PresupuestoDeTratamiento>) {
    setErrores({})
    setGuardando(true)
    try {
      setDatos(await cambio())
      setModo(null)
      setAAnular(null)
      onCambio?.()
    } catch (causa) {
      const leidos = leerErrores(causa)
      if (leidos) setErrores(leidos)
      else onSesionVencida()
    } finally {
      setGuardando(false)
    }
  }

  const presupuesto = datos?.presupuesto ?? null
  const saldado = presupuesto !== null && Number(presupuesto.saldoPendiente) === 0

  function enviarMonto(evento: FormEvent) {
    evento.preventDefault()
    const valor = leerMonto(monto)
    if (modo === 'pago') void guardar(() => api.pagar(valor))
    else void guardar(() => (presupuesto ? api.cambiarMonto(valor) : api.crear(valor)))
  }

  const errorMonto = errores.montoTotal ?? errores.monto

  return (
    <>
      {conTitulo && datos && (
        <h2>
          {datos.tratamiento.nombre} · {datos.paciente.nombre}
        </h2>
      )}
      <h3>Presupuesto</h3>
      {!datos && !errores.general && <p>Cargando el presupuesto…</p>}
      {datos && !presupuesto && <p>Este tratamiento no tiene presupuesto.</p>}
      {presupuesto && (
        <>
          <p>
            {NOMBRE_ESTADO_PRESUPUESTO[presupuesto.estado]} · {fechaLarga(presupuesto.fecha)}
          </p>
          <p>
            Costo total: <strong>{precio(presupuesto.montoTotal)}</strong>
          </p>
          {presupuesto.estado !== 'RECHAZADO' && (
            <p>
              Saldo pendiente: <strong>{precio(presupuesto.saldoPendiente)}</strong>
            </p>
          )}
        </>
      )}
      {datos && Number(datos.cobradoEnTurnos) > 0 && (
        <p className="aviso">
          Los turnos vinculados ya tienen cobros por {precio(datos.cobradoEnTurnos)}. No se
          descuentan de este saldo.
        </p>
      )}

      {presupuesto && presupuesto.pagos.length > 0 && (
        <>
          <h4>Pagos</h4>
          <ul className="lista">
            {presupuesto.pagos.map((pago) => (
              <li key={pago.id}>
                <span className={pago.anulado ? 'no-vigente' : undefined}>
                  <strong>{precio(pago.monto)}</strong> · {fechaLarga(pago.fecha)}
                  {pago.anulado && ' (anulado)'}
                </span>
                {!pago.anulado && (
                  <span className="acciones">
                    {aAnular === pago.id ? (
                      <>
                        ¿Anular el pago? Se registra un gasto por el mismo monto.
                        <button
                          disabled={guardando}
                          onClick={() => void guardar(() => api.anularPago(pago.id))}
                        >
                          Sí, anular
                        </button>
                        <button onClick={() => setAAnular(null)}>No</button>
                      </>
                    ) : (
                      <button
                        disabled={guardando}
                        onClick={() => {
                          abrir(null)
                          setAAnular(pago.id)
                        }}
                      >
                        Anular
                      </button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {errores.general && <p role="alert" className="error">{errores.general}</p>}

      {datos && modo === null && (
        <p className="acciones">
          {!presupuesto && !datos.tratamiento.cancelado && (
            <button onClick={() => abrir('monto')}>Generar presupuesto</button>
          )}
          {presupuesto?.estado === 'PENDIENTE' && (
            <>
              <button onClick={() => abrir('aceptar')}>Marcar como aceptado</button>
              <button onClick={() => abrir('rechazar')}>Marcar como rechazado</button>
            </>
          )}
          {presupuesto && presupuesto.estado !== 'ACEPTADO' && (
            <button onClick={() => abrir('monto', String(Number(presupuesto.montoTotal)))}>
              {presupuesto.estado === 'RECHAZADO' ? 'Presentar otro monto' : 'Cambiar el monto'}
            </button>
          )}
          {presupuesto?.estado === 'ACEPTADO' && !saldado && (
            <button onClick={() => abrir('pago')}>Registrar pago</button>
          )}
        </p>
      )}

      {(modo === 'aceptar' || modo === 'rechazar') && (
        <p className="acciones">
          {modo === 'aceptar'
            ? '¿El paciente aceptó el presupuesto? Después no se puede cambiar el monto.'
            : '¿El paciente rechazó el presupuesto? No se podrán registrar pagos ni agregar sesiones.'}
          <button
            disabled={guardando}
            onClick={() =>
              void guardar(() => api.responder(modo === 'aceptar' ? 'ACEPTADO' : 'RECHAZADO'))
            }
          >
            Sí, confirmar
          </button>
          <button onClick={() => abrir(null)}>No</button>
        </p>
      )}

      {(modo === 'monto' || modo === 'pago') && (
        <form className="formulario" onSubmit={enviarMonto} noValidate>
          <label>
            {modo === 'pago' ? 'Monto del pago (pesos) *' : 'Costo total (pesos) *'}
            <input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
            />
            {errorMonto && <span role="alert" className="error">{errorMonto}</span>}
          </label>
          <div className="acciones">
            <button type="submit" disabled={guardando}>
              {guardando ? 'Guardando…' : modo === 'pago' ? 'Guardar pago' : 'Guardar presupuesto'}
            </button>
            <button type="button" disabled={guardando} onClick={() => abrir(null)}>
              Descartar
            </button>
          </div>
        </form>
      )}
    </>
  )
}
