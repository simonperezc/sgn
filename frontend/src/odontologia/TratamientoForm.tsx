import { useState, type FormEvent } from 'react'
import type { Errores } from '../negocios/validacion'
import type { DatosTratamiento } from './api'
import { leerErrores } from './errores'

interface Props {
  titulo: string
  nombreInicial?: string
  sesionesIniciales?: number
  guardar: (datos: DatosTratamiento) => Promise<void>
  onCerrar: () => void
  onSesionVencida: () => void
}

/** Alta y edición de un tratamiento (CU 14, paso 5). */
export default function TratamientoForm({
  titulo,
  nombreInicial = '',
  sesionesIniciales,
  guardar,
  onCerrar,
  onSesionVencida,
}: Props) {
  const [nombre, setNombre] = useState(nombreInicial)
  const [sesiones, setSesiones] = useState(sesionesIniciales?.toString() ?? '')
  const [errores, setErrores] = useState<Errores>({})
  const [guardando, setGuardando] = useState(false)

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    setErrores({})
    setGuardando(true)
    try {
      await guardar({ nombre, sesionesPlanificadas: sesiones === '' ? null : Number(sesiones) })
    } catch (causa) {
      const leidos = leerErrores(causa)
      if (leidos) setErrores(leidos)
      else onSesionVencida()
      setGuardando(false)
    }
  }

  return (
    <form className="formulario" onSubmit={(e) => void enviar(e)} noValidate>
      <h4>{titulo}</h4>
      <label>
        Nombre *
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} />
        {errores.nombre && <span role="alert" className="error">{errores.nombre}</span>}
      </label>
      <label>
        Sesiones planificadas *
        <input
          type="number"
          min={1}
          step={1}
          value={sesiones}
          onChange={(e) => setSesiones(e.target.value)}
        />
        {errores.sesionesPlanificadas && (
          <span role="alert" className="error">{errores.sesionesPlanificadas}</span>
        )}
      </label>
      {errores.general && <span role="alert" className="error">{errores.general}</span>}
      <div className="acciones">
        <button type="submit" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar tratamiento'}
        </button>
        <button type="button" onClick={onCerrar} disabled={guardando}>
          Descartar
        </button>
      </div>
    </form>
  )
}
