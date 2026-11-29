import { useEffect, useState } from 'react'
import { obtenerPolitica, type PoliticaCliente } from './api'
import { MENSAJE_TELEFONO_INVALIDO, telefonoValido } from './telefono'

export interface DatosCliente {
  nombre: string
  telefono: string
  nota: string
}

export type ErroresDatos = Partial<Record<'nombre' | 'telefono' | 'nota' | 'consentimiento', string>>

export const MAX_NOTA = 500

interface Props {
  negocioId: string
  datos: DatosCliente
  errores: ErroresDatos
  onCambiar: (datos: DatosCliente) => void
  onErrores: (errores: ErroresDatos) => void
  onVolver: () => void
  /** El cliente aceptó la cláusula, con datos válidos (RF-78). */
  onAceptar: (politica: PoliticaCliente) => void
  /** CU 2 (3a): rechazó la cláusula; no se envía nada (RF-79). */
  onRechazar: () => void
}

function validar(datos: DatosCliente): ErroresDatos {
  const errores: ErroresDatos = {}
  if (datos.nombre.trim() === '') errores.nombre = 'Ingresá tu nombre'
  if (datos.telefono.trim() === '') errores.telefono = 'Ingresá tu teléfono'
  else if (!telefonoValido(datos.telefono)) errores.telefono = MENSAJE_TELEFONO_INVALIDO
  if (datos.nota.length > MAX_NOTA) {
    errores.nota = `La nota no puede superar los ${MAX_NOTA} caracteres`
  }
  return errores
}

/** Paso 2 de 3: datos de contacto, nota opcional (RF-30) y cláusula (CU 7, pasos 5 a 7). */
export default function PasoDatos({
  negocioId,
  datos,
  errores,
  onCambiar,
  onErrores,
  onVolver,
  onAceptar,
  onRechazar,
}: Props) {
  const [politica, setPolitica] = useState<PoliticaCliente | null>(null)
  const [errorPolitica, setErrorPolitica] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let cancelado = false
    obtenerPolitica(negocioId)
      .then((datosPolitica) => {
        if (!cancelado) {
          setPolitica(datosPolitica)
          setErrorPolitica(null)
        }
      })
      .catch((error: unknown) => {
        if (!cancelado) setErrorPolitica((error as Error).message)
      })
    return () => {
      cancelado = true
    }
  }, [negocioId, intento])

  const cambiar = (campo: keyof DatosCliente, valor: string) =>
    onCambiar({ ...datos, [campo]: valor })

  function aceptar() {
    if (!politica) return
    const encontrados = validar(datos)
    onErrores(encontrados)
    if (Object.keys(encontrados).length === 0) {
      onAceptar(politica)
    }
  }

  return (
    <div className="formulario">
      <label>
        Nombre *
        <input
          value={datos.nombre}
          autoComplete="name"
          maxLength={100}
          onChange={(e) => cambiar('nombre', e.target.value)}
        />
        {errores.nombre && (
          <span role="alert" className="error">
            {errores.nombre}
          </span>
        )}
      </label>
      <label>
        Teléfono *
        <input
          type="tel"
          value={datos.telefono}
          autoComplete="tel"
          placeholder="09X XXX XXX"
          onChange={(e) => cambiar('telefono', e.target.value)}
        />
        {errores.telefono && (
          <span role="alert" className="error">
            {errores.telefono}
          </span>
        )}
      </label>
      <label>
        Nota para el negocio (opcional)
        <textarea
          rows={3}
          value={datos.nota}
          maxLength={MAX_NOTA}
          onChange={(e) => cambiar('nota', e.target.value)}
        />
        <span className="detalle">
          {datos.nota.length}/{MAX_NOTA}
        </span>
        {errores.nota && (
          <span role="alert" className="error">
            {errores.nota}
          </span>
        )}
      </label>

      <fieldset>
        <legend>Consentimiento para el uso de tus datos</legend>
        {!politica && !errorPolitica && <p>Cargando la cláusula…</p>}
        {errorPolitica && (
          <p role="alert" className="error">
            {errorPolitica}{' '}
            <button type="button" className="boton-texto" onClick={() => setIntento((n) => n + 1)}>
              Reintentar
            </button>
          </p>
        )}
        {politica && (
          <div className="clausula" tabIndex={0} aria-label="Cláusula de consentimiento">
            {politica.texto}
          </div>
        )}
        {errores.consentimiento && (
          <span role="alert" className="error">
            {errores.consentimiento}
          </span>
        )}
      </fieldset>

      <div className="acciones">
        <button type="button" onClick={onVolver}>
          Volver
        </button>
        <button type="button" disabled={!politica} onClick={onRechazar}>
          No acepto
        </button>
        <button type="button" className="boton-principal" disabled={!politica} onClick={aceptar}>
          Acepto y continúo
        </button>
      </div>
    </div>
  )
}
