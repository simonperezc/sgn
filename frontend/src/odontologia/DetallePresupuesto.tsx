import { Link, useParams } from 'react-router'
import PresupuestoDelTratamiento from './PresupuestoDelTratamiento'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
  /** Tiene el panel de tratamientos: se enlaza la ficha. */
  verTratamientos: boolean
}

/** Presupuesto de un tratamiento, para quien no usa el panel de tratamientos. */
export default function DetallePresupuesto({
  idToken,
  negocioId,
  onSesionVencida,
  verTratamientos,
}: Props) {
  const { tratamientoId = '' } = useParams()
  return (
    <section>
      <p className="acciones">
        <Link to={`/negocios/${negocioId}/presupuestos`}>Volver a presupuestos</Link>
        {verTratamientos && (
          <Link to={`/negocios/${negocioId}/tratamientos/${tratamientoId}`}>
            Ver el tratamiento
          </Link>
        )}
      </p>
      <PresupuestoDelTratamiento
        key={tratamientoId}
        idToken={idToken}
        negocioId={negocioId}
        tratamientoId={tratamientoId}
        conTitulo
        onSesionVencida={onSesionVencida}
      />
    </section>
  )
}
