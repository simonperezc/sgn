import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { fechaLarga, hoy } from '../agenda/fechas'
import { SesionVencidaError } from '../auth/api'
import { DatosInvalidosError, OperacionRechazadaError } from '../negocios/api'
import { precio } from '../reserva/formato'
import {
  NOMBRE_ORIGEN,
  definirMeta,
  eliminarMovimiento,
  guardarMovimiento,
  obtenerResumen,
  quitarMeta,
  type Movimiento,
  type Periodo,
  type Resumen,
  type TipoMovimiento,
} from './api'
import { moverPeriodo, NOMBRE_META, NOMBRE_PERIODO, nombreDelPeriodo } from './periodo'
import './finanzas.css'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
}

type Errores = Record<string, string>

const ERROR_GENERAL = 'No pudimos completar la operación. Probá de nuevo en unos minutos.'

/** "1250,50" o "1250.50" → 1250.5; vacío → null (el backend avisa que falta). */
function leerMonto(texto: string): number | null {
  if (texto.trim() === '') return null
  const numero = Number(texto.replace(',', '.'))
  return Number.isNaN(numero) ? Number.NaN : numero
}

/**
 * Panel de finanzas (CU 12): ingresos y gastos (RF-45, RF-46), meta del
 * período y su progreso (RF-47, RF-48) y estadísticas (RF-49 a RF-51, RF-92).
 */
export default function Finanzas({ idToken, negocioId, onSesionVencida }: Props) {
  const [periodo, setPeriodo] = useState<Periodo>('MENSUAL')
  const [fecha, setFecha] = useState(hoy)
  const [resumen, setResumen] = useState<Resumen | null>(null)
  const [version, setVersion] = useState(0)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)

  // Formulario de movimiento
  const [editando, setEditando] = useState<Movimiento | null>(null)
  const [tipo, setTipo] = useState<TipoMovimiento>('INGRESO')
  const [monto, setMonto] = useState('')
  const [concepto, setConcepto] = useState('')
  const [fechaMovimiento, setFechaMovimiento] = useState(hoy)
  const [errores, setErrores] = useState<Errores>({})
  const [aEliminar, setAEliminar] = useState<string | null>(null)

  // Meta
  const [montoMeta, setMontoMeta] = useState('')
  const [errorMeta, setErrorMeta] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    obtenerResumen(idToken, negocioId, periodo, fecha)
      .then((datos) => {
        if (!cancelado) {
          setResumen(datos)
          setErrorCarga(null)
        }
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else setErrorCarga('No pudimos cargar las finanzas. Probá de nuevo en unos minutos.')
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, periodo, fecha, version, onSesionVencida])

  function erroresDe(causa: unknown, alAsignar: (errores: Errores) => void) {
    if (causa instanceof SesionVencidaError) onSesionVencida()
    else if (causa instanceof DatosInvalidosError)
      alAsignar(Object.fromEntries(causa.campos.map((c) => [c.campo, c.mensaje])))
    else if (causa instanceof OperacionRechazadaError) alAsignar({ general: causa.message })
    else alAsignar({ general: ERROR_GENERAL })
  }

  function limpiar() {
    setEditando(null)
    setTipo('INGRESO')
    setMonto('')
    setConcepto('')
    setFechaMovimiento(hoy())
    setErrores({})
  }

  async function guardar(evento: FormEvent) {
    evento.preventDefault()
    setErrores({})
    const valor = leerMonto(monto)
    if (Number.isNaN(valor)) {
      // CU 12 (2a), CP-S4-46: no numérico.
      setErrores({ monto: 'El monto debe ser un número mayor a 0, con hasta 2 decimales' })
      return
    }
    try {
      await guardarMovimiento(
        idToken,
        negocioId,
        { tipo, monto: valor, concepto, fecha: fechaMovimiento },
        editando?.id,
      )
      limpiar()
      setVersion((v) => v + 1)
    } catch (causa) {
      erroresDe(causa, setErrores)
    }
  }

  async function eliminar(id: string) {
    try {
      await eliminarMovimiento(idToken, negocioId, id)
      setAEliminar(null)
      if (editando?.id === id) limpiar()
      setVersion((v) => v + 1)
    } catch (causa) {
      erroresDe(causa, setErrores)
    }
  }

  async function guardarMeta(evento: FormEvent) {
    evento.preventDefault()
    setErrorMeta(null)
    const valor = leerMonto(montoMeta)
    if (valor === null || Number.isNaN(valor) || valor <= 0) {
      // CP-S4-51: 0 o negativo se rechaza.
      setErrorMeta('La meta debe ser un número mayor a 0, con hasta 2 decimales')
      return
    }
    try {
      await definirMeta(idToken, negocioId, periodo, valor)
      setMontoMeta('')
      setVersion((v) => v + 1)
    } catch (causa) {
      erroresDe(causa, (e) => setErrorMeta(Object.values(e)[0]))
    }
  }

  async function borrarMeta() {
    try {
      await quitarMeta(idToken, negocioId, periodo)
      setVersion((v) => v + 1)
    } catch (causa) {
      erroresDe(causa, (e) => setErrorMeta(Object.values(e)[0]))
    }
  }

  const estadisticas = resumen?.estadisticas

  return (
    <section className="finanzas">
      <h2>Finanzas</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
      </p>

      <div className="selector-periodo" role="group" aria-label="Período">
        {(['SEMANAL', 'MENSUAL', 'ANUAL'] as const).map((opcion) => (
          <button
            key={opcion}
            aria-pressed={periodo === opcion}
            className={periodo === opcion ? 'elegido' : undefined}
            onClick={() => {
              setPeriodo(opcion)
              setErrorMeta(null)
            }}
          >
            {NOMBRE_PERIODO[opcion]}
          </button>
        ))}
      </div>
      <div className="navegacion-dia">
        <button aria-label="Período anterior" onClick={() => setFecha(moverPeriodo(periodo, fecha, -1))}>
          ←
        </button>
        <strong className="nombre-periodo">
          {resumen && resumen.periodo === periodo
            ? nombreDelPeriodo(periodo, resumen.desde, resumen.hasta)
            : '…'}
        </strong>
        <button aria-label="Período siguiente" onClick={() => setFecha(moverPeriodo(periodo, fecha, 1))}>
          →
        </button>
      </div>
      <p>
        <button className="boton-texto" onClick={() => setFecha(hoy())}>
          Ir al período actual
        </button>
      </p>

      {errorCarga && (
        <p role="alert" className="error">
          {errorCarga}
        </p>
      )}

      {resumen && (
        <>
          <div className="tarjetas">
            <div className="tarjeta">
              <span>Ingresos</span>
              <strong>{precio(resumen.ingresos)}</strong>
            </div>
            <div className="tarjeta">
              <span>Gastos</span>
              <strong>{precio(resumen.gastos)}</strong>
            </div>
            <div className="tarjeta">
              <span>Balance</span>
              <strong className={Number(resumen.balance) < 0 ? 'negativo' : undefined}>
                {precio(resumen.balance)}
              </strong>
            </div>
          </div>

          <h3>Meta {NOMBRE_META[periodo]}</h3>
          {resumen.meta ? (
            <div className="meta">
              <p>
                Meta: <strong>{precio(resumen.meta.monto)}</strong> · Progreso:{' '}
                <strong>{resumen.meta.porcentaje.toLocaleString('es-UY')} %</strong>
                {resumen.meta.cumplida && <span className="cumplida"> · ¡Meta cumplida!</span>}
              </p>
              <progress max={100} value={Math.min(resumen.meta.porcentaje, 100)}>
                {resumen.meta.porcentaje} %
              </progress>
            </div>
          ) : (
            <p>Todavía no definiste una meta {NOMBRE_META[periodo]}.</p>
          )}
          <form className="formulario formulario-meta" onSubmit={(e) => void guardarMeta(e)} noValidate>
            <label>
              {resumen.meta ? 'Cambiar la meta' : 'Definir la meta'} (pesos)
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={montoMeta}
                onChange={(e) => setMontoMeta(e.target.value)}
              />
            </label>
            {errorMeta && (
              <span role="alert" className="error">
                {errorMeta}
              </span>
            )}
            <div className="acciones">
              <button type="submit">Guardar meta</button>
              {resumen.meta && (
                <button type="button" onClick={() => void borrarMeta()}>
                  Quitar meta
                </button>
              )}
            </div>
          </form>

          {estadisticas && (
            <>
              <h3>Estadísticas del período</h3>
              <div className="tarjetas">
                <div className="tarjeta">
                  <span>Clientes atendidos</span>
                  <strong>{estadisticas.clientesAtendidos}</strong>
                </div>
                <div className="tarjeta">
                  <span>Servicios realizados</span>
                  <strong>{estadisticas.serviciosRealizados}</strong>
                </div>
                <div className="tarjeta">
                  <span>Inasistencias</span>
                  <strong>{estadisticas.inasistencias}</strong>
                </div>
                <div className="tarjeta">
                  <span>Servicio más demandado</span>
                  <strong>
                    {estadisticas.masDemandados.length === 0
                      ? 'Sin datos'
                      : estadisticas.masDemandados
                          .map((s) => `${s.servicio} (${s.cantidad})`)
                          .join(', ')}
                  </strong>
                </div>
              </div>
              <p className="detalle">Se cuentan los turnos cerrados del período.</p>
            </>
          )}

          <form className="formulario" onSubmit={(e) => void guardar(e)} noValidate>
            <h3>{editando ? 'Editar movimiento' : 'Registrar un ingreso o un gasto'}</h3>
            <fieldset>
              <legend>Tipo</legend>
              {(['INGRESO', 'GASTO'] as const).map((opcion) => (
                <label key={opcion} className="opcion-resultado">
                  <input
                    type="radio"
                    name="tipo"
                    checked={tipo === opcion}
                    onChange={() => setTipo(opcion)}
                  />
                  {opcion === 'INGRESO' ? 'Ingreso' : 'Gasto'}
                </label>
              ))}
            </fieldset>
            <label>
              Monto (pesos) *
              <input
                type="text"
                inputMode="decimal"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
              />
              {errores.monto && (
                <span role="alert" className="error">
                  {errores.monto}
                </span>
              )}
            </label>
            <label>
              Concepto *
              <input value={concepto} maxLength={200} onChange={(e) => setConcepto(e.target.value)} />
              {errores.concepto && (
                <span role="alert" className="error">
                  {errores.concepto}
                </span>
              )}
            </label>
            <label>
              Fecha *
              <input
                type="date"
                value={fechaMovimiento}
                onChange={(e) => setFechaMovimiento(e.target.value)}
              />
              {errores.fecha && (
                <span role="alert" className="error">
                  {errores.fecha}
                </span>
              )}
            </label>
            {errores.general && (
              <span role="alert" className="error">
                {errores.general}
              </span>
            )}
            <div className="acciones">
              <button type="submit">{editando ? 'Guardar cambios' : 'Registrar'}</button>
              {editando && (
                <button type="button" onClick={limpiar}>
                  Cancelar
                </button>
              )}
            </div>
          </form>

          <h3>Movimientos del período</h3>
          {resumen.movimientos.length === 0 && <p>No hay movimientos en este período.</p>}
          <ul className="lista">
            {resumen.movimientos.map((movimiento) => (
              <li key={movimiento.id}>
                <span>
                  <strong className={movimiento.tipo === 'GASTO' ? 'negativo' : undefined}>
                    {movimiento.tipo === 'GASTO' ? '− ' : '+ '}
                    {precio(movimiento.monto)}
                  </strong>{' '}
                  · {movimiento.concepto}
                  <span className="detalle-turno">
                    {fechaLarga(movimiento.fecha)}
                    {movimiento.origen !== 'MANUAL' && ` · ${NOMBRE_ORIGEN[movimiento.origen]}`}
                  </span>
                </span>
                {movimiento.editable &&
                  (aEliminar === movimiento.id ? (
                    <span className="acciones">
                      ¿Eliminar este movimiento?
                      <button onClick={() => void eliminar(movimiento.id)}>Sí, eliminar</button>
                      <button onClick={() => setAEliminar(null)}>No</button>
                    </span>
                  ) : (
                    <span className="acciones">
                      <button
                        onClick={() => {
                          setEditando(movimiento)
                          setTipo(movimiento.tipo)
                          setMonto(String(Number(movimiento.monto)))
                          setConcepto(movimiento.concepto)
                          setFechaMovimiento(movimiento.fecha)
                          setErrores({})
                        }}
                      >
                        Editar
                      </button>
                      <button onClick={() => setAEliminar(movimiento.id)}>Eliminar</button>
                    </span>
                  ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
