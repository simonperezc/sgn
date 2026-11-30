import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { listarPendientesCierre } from './api'

interface Props {
  idToken: string
  negocioId: string
}

/** Contador de turnos pendientes de cierre en el panel; no se muestra si no hay. */
export default function AvisoPendientes({ idToken, negocioId }: Props) {
  const [cantidad, setCantidad] = useState(0)

  useEffect(() => {
    let cancelado = false
    listarPendientesCierre(idToken, negocioId)
      .then((pendientes) => {
        if (!cancelado) setCantidad(pendientes.length)
      })
      // Es un aviso: si falla, el panel sigue funcionando sin él.
      .catch(() => undefined)
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId])

  if (cantidad === 0) return null
  return (
    <p className="aviso">
      <Link to={`/negocios/${negocioId}/pendientes-cierre`}>
        {cantidad === 1
          ? 'Tenés 1 turno pendiente de cierre'
          : `Tenés ${cantidad} turnos pendientes de cierre`}
      </Link>
    </p>
  )
}
