import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { listarPacientes, listarTratamientos, type Paciente, type TratamientoResumen } from './api'
import ListaTratamientos from './ListaTratamientos'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
}

/** Panel "Tratamientos": los que están en curso y la ficha de cada paciente (CU 14). */
export default function Tratamientos({ idToken, negocioId, onSesionVencida }: Props) {
  const [pacientes, setPacientes] = useState<Paciente[] | null>(null)
  const [tratamientos, setTratamientos] = useState<TratamientoResumen[]>([])
  const [filtro, setFiltro] = useState('')
  const [fallo, setFallo] = useState(false)

  useEffect(() => {
    let cancelado = false
    Promise.all([listarPacientes(idToken, negocioId), listarTratamientos(idToken, negocioId)])
      .then(([losPacientes, losTratamientos]) => {
        if (cancelado) return
        setPacientes(losPacientes)
        setTratamientos(losTratamientos)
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

  const enCurso = tratamientos.filter((t) => t.estado === 'EN_CURSO')

  return (
    <section>
      <h2>Tratamientos</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
      </p>
      {pacientes && (
        <>
          <h3>En curso</h3>
          {enCurso.length === 0 && <p>No hay tratamientos en curso.</p>}
          <ListaTratamientos negocioId={negocioId} tratamientos={enCurso} conPaciente />
        </>
      )}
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
