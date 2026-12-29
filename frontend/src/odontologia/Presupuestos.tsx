import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { precio } from '../reserva/formato'
import { listarPresupuestos, NOMBRE_ESTADO_PRESUPUESTO, type PresupuestoResumen } from './api'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
}

function detalle({ presupuesto }: PresupuestoResumen): string {
  if (!presupuesto) return 'Sin presupuesto'
  const estado = NOMBRE_ESTADO_PRESUPUESTO[presupuesto.estado]
  return presupuesto.estado === 'RECHAZADO'
    ? estado
    : `${estado} · Saldo ${precio(presupuesto.saldoPendiente)}`
}

/** Panel "Presupuestos": cada tratamiento con su presupuesto y su saldo (CU 15). */
export default function Presupuestos({ idToken, negocioId, onSesionVencida }: Props) {
  const [lista, setLista] = useState<PresupuestoResumen[] | null>(null)
  const [fallo, setFallo] = useState(false)

  useEffect(() => {
    let cancelado = false
    listarPresupuestos(idToken, negocioId)
      .then((datos) => {
        if (!cancelado) setLista(datos)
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

  return (
    <section>
      <h2>Presupuestos</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
      </p>
      {fallo && (
        <p role="alert">No pudimos cargar los presupuestos. Probá de nuevo en unos minutos.</p>
      )}
      {!fallo && !lista && <p>Cargando los presupuestos…</p>}
      {lista?.length === 0 && (
        <p>Todavía no hay tratamientos. El presupuesto se genera sobre un tratamiento.</p>
      )}
      <ul className="lista">
        {lista?.map((item) => (
          <li key={item.tratamiento.id}>
            <span>
              <Link to={`/negocios/${negocioId}/presupuestos/${item.tratamiento.id}`}>
                {item.tratamiento.nombre}
              </Link>{' '}
              · {item.paciente.nombre}
            </span>
            <span>{detalle(item)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
