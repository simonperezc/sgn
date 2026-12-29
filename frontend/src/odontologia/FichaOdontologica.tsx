import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { OperacionRechazadaError } from '../negocios/api'
import Antecedentes from './Antecedentes'
import ConsentimientoSalud from './ConsentimientoSalud'
import TratamientosDelPaciente from './TratamientosDelPaciente'
import { obtenerFichaOdontologica, type FichaOdontologica as Ficha } from './api'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
  /** Tiene el panel de clientes: se enlaza la ficha de contacto. */
  verClientes: boolean
}

/** Ficha odontológica del paciente (CU 14). */
export default function FichaOdontologica({
  idToken,
  negocioId,
  onSesionVencida,
  verClientes,
}: Props) {
  const { clienteId = '' } = useParams()
  const [ficha, setFicha] = useState<Ficha | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelado = false
    obtenerFichaOdontologica(idToken, negocioId, clienteId)
      .then((datos) => {
        if (cancelado) return
        setFicha(datos)
        setError(null)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else if (
          causa instanceof OperacionRechazadaError &&
          (causa.status === 404 || causa.status === 400)
        )
          setError('No encontramos ese paciente.')
        else setError('No pudimos cargar la ficha. Probá de nuevo en unos minutos.')
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, clienteId, onSesionVencida, version])

  const comunes = {
    idToken,
    negocioId,
    clienteId,
    onCambio: () => setVersion((v) => v + 1),
    onSesionVencida,
  }

  return (
    <section>
      <h2>{ficha ? `Ficha odontológica de ${ficha.nombre}` : 'Ficha odontológica'}</h2>
      <p className="acciones">
        <Link to={`/negocios/${negocioId}/tratamientos`}>Volver a tratamientos</Link>
        {ficha && verClientes && (
          <Link to={`/negocios/${negocioId}/clientes/${ficha.id}`}>Datos de contacto y turnos</Link>
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      {!ficha && !error && <p>Cargando la ficha…</p>}
      {ficha && (
        <>
          <ConsentimientoSalud {...comunes} fecha={ficha.consentimientoSalud} />
          <Antecedentes
            {...comunes}
            antecedentes={ficha.antecedentes}
            puedeAgregar={ficha.consentimientoSalud !== null}
          />
          <TratamientosDelPaciente
            {...comunes}
            tratamientos={ficha.tratamientos}
            puedeAgregar={ficha.consentimientoSalud !== null}
          />
        </>
      )}
    </section>
  )
}
