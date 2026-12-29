import { Link } from 'react-router'
import type { Negocio, Plantilla } from './api'
import AvisoAResolver from '../agenda/AvisoAResolver'
import AvisoPendientes from '../agenda/AvisoPendientes'
import AvisoNotificaciones from '../notificaciones/AvisoNotificaciones'
import FotoNegocio from './FotoNegocio'
import { NOMBRE_PANEL, PANELES_DISPONIBLES, puedeUsar } from './paneles'

const NOMBRE_PLANTILLA: Record<Plantilla, string> = {
  ODONTOLOGIA: 'Odontología',
  NUTRICION: 'Nutrición',
  GENERICO: 'Genérico básico',
}

interface Props {
  idToken: string
  negocio: Negocio
}

/**
 * Panel general: datos del negocio y sus paneles (RF-18, RF-23). Un empleado
 * ve solo los paneles que tiene permitidos (RF-55, CP-S5-10).
 */
export default function PanelNegocio({ idToken, negocio }: Props) {
  const esDueno = negocio.rol === 'DUENO'
  return (
    <section>
      {negocio.tieneFoto && <FotoNegocio idToken={idToken} negocioId={negocio.id} />}
      <h2>{negocio.nombre}</h2>
      {!esDueno && <p className="etiqueta">Trabajás en este negocio como empleado.</p>}
      {puedeUsar(negocio, 'agenda') && (
        <>
          <AvisoNotificaciones idToken={idToken} negocioId={negocio.id} />
          <AvisoAResolver idToken={idToken} negocioId={negocio.id} />
          <AvisoPendientes idToken={idToken} negocioId={negocio.id} />
        </>
      )}
      <p>Plantilla: {NOMBRE_PLANTILLA[negocio.plantilla]}</p>
      {negocio.direccion && <p>Dirección: {negocio.direccion}</p>}
      {negocio.contacto && <p>Contacto: {negocio.contacto}</p>}
      {esDueno && (
        <p>
          <Link to={`/negocios/${negocio.id}/datos`}>Editar datos del negocio</Link>
        </p>
      )}
      {negocio.paneles.length === 0 && (
        <p className="aviso">Todavía no tenés paneles habilitados en este negocio.</p>
      )}
      <ul className="paneles">
        {negocio.paneles.map((panel) => {
          const nombre = NOMBRE_PANEL[panel] ?? panel
          return (
            <li key={panel}>
              {PANELES_DISPONIBLES.has(panel) ? (
                <Link to={`/negocios/${negocio.id}/${panel}`}>{nombre}</Link>
              ) : (
                nombre
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
