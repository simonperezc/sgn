import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { listarNotificaciones } from './api'

/** Contador de notificaciones sin leer en el panel; no se muestra si no hay. */
export default function AvisoNotificaciones({
  idToken,
  negocioId,
}: {
  idToken: string
  negocioId: string
}) {
  const [cantidad, setCantidad] = useState(0)

  useEffect(() => {
    let cancelado = false
    listarNotificaciones(idToken, negocioId)
      .then((panel) => {
        if (!cancelado) setCantidad(panel.noLeidas)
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
      <Link to={`/negocios/${negocioId}/notificaciones`}>
        {cantidad === 1
          ? 'Tenés 1 notificación nueva'
          : `Tenés ${cantidad} notificaciones nuevas`}
      </Link>
    </p>
  )
}
