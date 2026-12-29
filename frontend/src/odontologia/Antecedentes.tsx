import { useState, type FormEvent } from 'react'
import { SesionVencidaError } from '../auth/api'
import { DatosInvalidosError, OperacionRechazadaError } from '../negocios/api'
import type { Errores } from '../negocios/validacion'
import { guardarAntecedente, type Antecedente, type TipoAntecedente } from './api'

interface Props {
  idToken: string
  negocioId: string
  clienteId: string
  antecedentes: Antecedente[]
  /** Se guardó un cambio: hay que volver a cargar la ficha. */
  onCambio: () => void
  onSesionVencida: () => void
}

const NOMBRE_TIPO: Record<TipoAntecedente, string> = {
  ALERGIA: 'Alergia',
  CONDICION_PREEXISTENTE: 'Condición preexistente',
}

const ERROR_GENERAL = 'No pudimos guardar el antecedente. Probá de nuevo en unos minutos.'

/** Antecedentes clínicos del paciente (CU 14, pasos 3 y 4; RF-57). */
export default function Antecedentes({
  idToken,
  negocioId,
  clienteId,
  antecedentes,
  onCambio,
  onSesionVencida,
}: Props) {
  /** Formulario abierto: uno nuevo o la corrección de uno existente. */
  const [editando, setEditando] = useState<'nuevo' | Antecedente | null>(null)
  const [tipo, setTipo] = useState<TipoAntecedente | ''>('')
  const [descripcion, setDescripcion] = useState('')
  const [errores, setErrores] = useState<Errores>({})
  const [guardando, setGuardando] = useState(false)

  function abrir(cual: 'nuevo' | Antecedente) {
    setErrores({})
    setTipo(cual === 'nuevo' ? '' : cual.tipo)
    setDescripcion(cual === 'nuevo' ? '' : cual.descripcion)
    setEditando(cual)
  }

  async function guardar(
    datos: Parameters<typeof guardarAntecedente>[3],
    antecedenteId?: string,
  ) {
    setErrores({})
    setGuardando(true)
    try {
      await guardarAntecedente(idToken, negocioId, clienteId, datos, antecedenteId)
      setEditando(null)
      onCambio()
    } catch (causa) {
      if (causa instanceof SesionVencidaError) onSesionVencida()
      else if (causa instanceof DatosInvalidosError)
        setErrores(Object.fromEntries(causa.campos.map((c) => [c.campo, c.mensaje])))
      else if (causa instanceof OperacionRechazadaError) setErrores({ general: causa.message })
      else setErrores({ general: ERROR_GENERAL })
    } finally {
      setGuardando(false)
    }
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    void guardar(
      { tipo, descripcion },
      editando === 'nuevo' || !editando ? undefined : editando.id,
    )
  }

  return (
    <>
      <h3>Antecedentes clínicos</h3>
      {antecedentes.length === 0 && <p>No hay antecedentes registrados.</p>}
      <ul className="lista">
        {antecedentes.map((antecedente) => (
          <li key={antecedente.id}>
            <span className={antecedente.vigente ? undefined : 'no-vigente'}>
              <strong>{NOMBRE_TIPO[antecedente.tipo]}</strong>: {antecedente.descripcion}
              {!antecedente.vigente && ' (ya no vigente)'}
              <br />
              <small>
                Registrado el {new Date(antecedente.fechaRegistro).toLocaleDateString('es-UY')}
              </small>
            </span>
            <span className="acciones">
              <button disabled={guardando} onClick={() => abrir(antecedente)}>
                Editar
              </button>
              <button
                disabled={guardando}
                onClick={() => void guardar({ vigente: !antecedente.vigente }, antecedente.id)}
              >
                {antecedente.vigente ? 'Marcar como no vigente' : 'Volver a vigente'}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {!editando && (
        <>
          {errores.general && <p role="alert" className="error">{errores.general}</p>}
          <p className="acciones">
            <button onClick={() => abrir('nuevo')}>Agregar antecedente</button>
          </p>
        </>
      )}
      {editando && (
        <form className="formulario" onSubmit={enviar} noValidate>
          <h4>{editando === 'nuevo' ? 'Nuevo antecedente' : 'Editar antecedente'}</h4>
          <label>
            Tipo *
            <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoAntecedente | '')}>
              <option value="">Elegí un tipo</option>
              {Object.entries(NOMBRE_TIPO).map(([valor, nombre]) => (
                <option key={valor} value={valor}>
                  {nombre}
                </option>
              ))}
            </select>
            {errores.tipo && <span role="alert" className="error">{errores.tipo}</span>}
          </label>
          <label>
            Descripción *
            <textarea
              rows={3}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
            />
            {errores.descripcion && (
              <span role="alert" className="error">{errores.descripcion}</span>
            )}
          </label>
          {errores.general && <span role="alert" className="error">{errores.general}</span>}
          <div className="acciones">
            <button type="submit" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar antecedente'}
            </button>
            <button type="button" onClick={() => setEditando(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </>
  )
}
