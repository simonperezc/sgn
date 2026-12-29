import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { listarTurnosAResolver } from './api'

/** Contador de turnos dentro de un cierre o una ausencia; no se muestra si no hay. */
export default function AvisoAResolver({
  idToken,
  negocioId,
}: {
  idToken: string
  negocioId: string
}) {
  const [cantidad, setCantidad] = useState(0)

  useEffect(() => {
    let cancelado = false
    listarTurnosAResolver(idToken, negocioId)
      .then((turnos) => {
        if (!cancelado) setCantidad(turnos.length)
      })
      // Es un aviso: si falla, la pantalla sigue funcionando sin él.
      .catch(() => undefined)
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId])

  if (cantidad === 0) return null
  return (
    <p className="aviso">
      <Link to={`/negocios/${negocioId}/turnos-a-resolver`}>
        {cantidad === 1
          ? 'Tenés 1 turno a resolver por un cierre o una ausencia'
          : `Tenés ${cantidad} turnos a resolver por un cierre o una ausencia`}
      </Link>
    </p>
  )
}
