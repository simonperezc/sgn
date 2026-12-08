import { Link } from 'react-router'
import type { ClienteResumen } from './api'

interface Props {
  negocioId: string
  cliente: ClienteResumen
  /** Solo con el panel de clientes se enlaza su ficha (RF-55, CP-S5-15). */
  enlace: boolean
}

/** Nombre del cliente en la agenda: enlace a su ficha si el usuario puede verla. */
export default function NombreCliente({ negocioId, cliente, enlace }: Props) {
  return enlace ? (
    <Link to={`/negocios/${negocioId}/clientes/${cliente.id}`}>{cliente.nombre}</Link>
  ) : (
    <span>{cliente.nombre}</span>
  )
}
