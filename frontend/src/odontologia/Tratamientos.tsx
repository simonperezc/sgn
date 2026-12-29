import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { listarPacientes, type Paciente } from './api'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
}

/** Panel "Tratamientos": acceso a la ficha odontológica de cada paciente (CU 14). */
export default function Tratamientos({ idToken, negocioId, onSesionVencida }: Props) {
  const [pacientes, setPacientes] = useState<Paciente[] | null>(null)
  const [filtro, setFiltro] = useState('')
  const [fallo, setFallo] = useState(false)

  useEffect(() => {
    let cancelado = false
    listarPacientes(idToken, negocioId)
      .then((datos) => {
        if (!cancelado) setPacientes(datos)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else setFallo(true)
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, onSesionVencida])

  const visibles = pacientes?.filter((paciente) =>
    paciente.nombre.toLowerCase().includes(filtro.trim().toLowerCase()),
  )

  return (
    <section>
      <h2>Tratamientos</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
      </p>
      <h3>Pacientes</h3>
      {fallo && (
        <p role="alert">No pudimos cargar los pacientes. Probá de nuevo en unos minutos.</p>
      )}
      {!fallo && !visibles && <p>Cargando los pacientes…</p>}
      {pacientes?.length === 0 && <p>Todavía no hay clientes registrados en el negocio.</p>}
      {pacientes && pacientes.length > 0 && (
        <div className="formulario">
          <label>
            Buscar paciente
            <input type="search" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          </label>
        </div>
      )}
      {pacientes && pacientes.length > 0 && visibles?.length === 0 && (
        <p>Ningún paciente coincide con la búsqueda.</p>
      )}
      <ul className="lista">
        {visibles?.map((paciente) => (
          <li key={paciente.id}>
            <Link to={`/negocios/${negocioId}/tratamientos/pacientes/${paciente.id}`}>
              {paciente.nombre}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
