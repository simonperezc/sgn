import { Link } from 'react-router'
import { NOMBRE_ESTADO, type TratamientoResumen } from './api'

interface Props {
  negocioId: string
  tratamientos: TratamientoResumen[]
  /** Muestra de quién es cada uno (panel del negocio). */
  conPaciente?: boolean
}

export default function ListaTratamientos({ negocioId, tratamientos, conPaciente }: Props) {
  return (
    <ul className="lista">
      {tratamientos.map((tratamiento) => (
        <li key={tratamiento.id}>
          <span>
            <Link to={`/negocios/${negocioId}/tratamientos/${tratamiento.id}`}>
              {tratamiento.nombre}
            </Link>
            {conPaciente && ` · ${tratamiento.paciente.nombre}`}
          </span>
          <span>
            {tratamiento.avance} · {NOMBRE_ESTADO[tratamiento.estado]}
          </span>
        </li>
      ))}
    </ul>
  )
}
