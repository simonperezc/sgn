import { useState } from 'react'
import { SesionVencidaError } from '../auth/api'
import { DatosInvalidosError, OperacionRechazadaError } from '../negocios/api'
import {
  cerrarTurno,
  editarNotaCierre,
  esCobrable,
  esPagoADevolver,
  NOMBRE_RESULTADO,
  registrarCobro,
  registrarDevolucion,
  yaEmpezo,
  type ResultadoTurno,
  type Turno,
} from './api'

interface Props {
  idToken: string
  negocioId: string
  turno: Turno
  onActualizado: (turno: Turno) => void
  onSesionVencida: () => void
}

type Modo = 'cerrar' | 'nota' | 'cobro' | 'devolucion' | null

const ERROR_GENERAL = 'No pudimos guardar el cambio. Probá de nuevo en unos minutos.'
const NO_OCURRIO = 'Solo pueden cerrarse turnos cuya fecha y hora ya pasaron.'

/** Monto escrito ("1500" o "1500,50"), o undefined si se deja vacío (se usa el precio). */
function leerMonto(texto: string): number | undefined {
  return texto.trim() === '' ? undefined : Number(texto.replace(',', '.'))
}

/**
 * Cierre del turno (CU 22), edición de la nota de cierre (1b) y registro del
 * cobro en efectivo. Se usa en la agenda y en la lista de pendientes de cierre.
 */
export default function AccionesCierre({
  idToken,
  negocioId,
  turno,
  onActualizado,
  onSesionVencida,
}: Props) {
  const [modo, setModo] = useState<Modo>(null)
  const [resultado, setResultado] = useState<ResultadoTurno | null>(null)
  const [nota, setNota] = useState('')
  const [cobrar, setCobrar] = useState(false)
  const [monto, setMonto] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const cerrado = turno.resultado !== null
  const cobrable = esCobrable(turno)

  function abrir(nuevo: Modo) {
    setError(null)
    if (nuevo === 'cerrar' && !yaEmpezo(turno)) {
      // CU 22 (1a), CP-S4-67.
      setModo(null)
      setError(NO_OCURRIO)
      return
    }
    setModo(nuevo)
    setResultado(null)
    setNota(nuevo === 'nota' ? (turno.notaCierre ?? '') : '')
    // Una reserva en efectivo pendiente se suele cobrar al atenderla.
    setCobrar(turno.pago?.metodo === 'EFECTIVO' && turno.pago.estado === 'PENDIENTE')
    setMonto('')
  }

  async function devolver() {
    setError(null)
    setGuardando(true)
    try {
      onActualizado(await registrarDevolucion(idToken, negocioId, turno.id))
      setModo(null)
    } catch (causa) {
      mostrarError(causa)
    } finally {
      setGuardando(false)
    }
  }

  function mostrarError(causa: unknown) {
    if (causa instanceof SesionVencidaError) {
      onSesionVencida()
    } else if (causa instanceof DatosInvalidosError) {
      setError(causa.campos.map((c) => c.mensaje).join('. '))
    } else if (causa instanceof OperacionRechazadaError) {
      setError(causa.message)
    } else {
      setError(ERROR_GENERAL)
    }
  }

  async function guardar() {
    setError(null)
    setGuardando(true)
    try {
      let actualizado: Turno
      if (modo === 'cerrar') {
        if (!resultado) {
          setError('Elegí el resultado: realizado o no asistió.')
          return
        }
        actualizado = await cerrarTurno(idToken, negocioId, turno.id, {
          resultado,
          ...(nota.trim() ? { nota: nota.trim() } : {}),
        })
        // El cierre ya quedó guardado; si el cobro falla, se informa aparte.
        if (cobrar && resultado === 'REALIZADO' && cobrable) {
          try {
            actualizado = await registrarCobro(idToken, negocioId, turno.id, leerMonto(monto))
          } catch (causa) {
            onActualizado(actualizado)
            setModo('cobro')
            mostrarError(causa)
            return
          }
        }
      } else if (modo === 'nota') {
        actualizado = await editarNotaCierre(idToken, negocioId, turno.id, nota.trim())
      } else {
        actualizado = await registrarCobro(idToken, negocioId, turno.id, leerMonto(monto))
      }
      setModo(null)
      onActualizado(actualizado)
    } catch (causa) {
      mostrarError(causa)
    } finally {
      setGuardando(false)
    }
  }

  const campoMonto = (
    <label>
      Monto cobrado (vacío = precio del servicio)
      <input
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        value={monto}
        onChange={(e) => setMonto(e.target.value)}
      />
    </label>
  )

  return (
    <div className="cierre-turno">
      {cerrado && turno.resultado && (
        <span className="detalle-turno">
          <strong>Cerrado: {NOMBRE_RESULTADO[turno.resultado]}</strong>
          {turno.notaCierre && ` · ${turno.notaCierre}`}
        </span>
      )}

      {/* RF-100: el negocio devuelve el pago fuera del sistema y lo registra acá. */}
      {esPagoADevolver(turno) &&
        (modo === 'devolucion' ? (
          <span className="acciones">
            ¿Ya le devolviste el pago al cliente? Se registra un gasto por el mismo monto.
            <button disabled={guardando} onClick={() => void devolver()}>
              Sí, registrar
            </button>
            <button onClick={() => setModo(null)}>No</button>
          </span>
        ) : (
          <span className="acciones">
            <button onClick={() => abrir('devolucion')}>Registrar devolución</button>
          </span>
        ))}

      {modo === null && turno.estado === 'CONFIRMADO' && (
        <span className="acciones">
          {cerrado ? (
            <button onClick={() => abrir('nota')}>Editar nota de cierre</button>
          ) : (
            <button onClick={() => abrir('cerrar')}>Cerrar turno</button>
          )}
          {cobrable && <button onClick={() => abrir('cobro')}>Registrar cobro</button>}
        </span>
      )}

      {turno.cobroAparte && turno.estado === 'CONFIRMADO' && (
        <span className="detalle-turno">Se cobra con el presupuesto de su tratamiento.</span>
      )}

      {modo === 'cerrar' && (
        <div className="formulario">
          <fieldset>
            <legend>Resultado del turno</legend>
            {(['REALIZADO', 'NO_ASISTIO'] as const).map((opcion) => (
              <label key={opcion} className="opcion-resultado">
                <input
                  type="radio"
                  name={`resultado-${turno.id}`}
                  checked={resultado === opcion}
                  onChange={() => setResultado(opcion)}
                />
                {NOMBRE_RESULTADO[opcion]}
              </label>
            ))}
          </fieldset>
          <label>
            Nota de cierre (opcional)
            <textarea rows={3} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} />
          </label>
          {cobrable && resultado === 'REALIZADO' && (
            <>
              <label className="opcion-resultado">
                <input type="checkbox" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} />
                Registrar el cobro en efectivo
              </label>
              {cobrar && campoMonto}
            </>
          )}
        </div>
      )}

      {modo === 'nota' && (
        <div className="formulario">
          <label>
            Nota de cierre
            <textarea rows={3} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} />
          </label>
        </div>
      )}

      {modo === 'cobro' && <div className="formulario">{campoMonto}</div>}

      {modo !== null && modo !== 'devolucion' && (
        <span className="acciones">
          <button className="boton-principal" disabled={guardando} onClick={() => void guardar()}>
            {guardando
              ? 'Guardando…'
              : modo === 'cerrar'
                ? 'Confirmar cierre'
                : modo === 'nota'
                  ? 'Guardar nota'
                  : 'Registrar cobro'}
          </button>
          <button disabled={guardando} onClick={() => setModo(null)}>
            Cancelar
          </button>
        </span>
      )}

      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </div>
  )
}
