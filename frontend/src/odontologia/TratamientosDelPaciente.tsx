import { useState } from 'react'
import { crearTratamiento, type TratamientoResumen } from './api'
import ListaTratamientos from './ListaTratamientos'
import TratamientoForm from './TratamientoForm'

interface Props {
  idToken: string
  negocioId: string
  clienteId: string
  tratamientos: TratamientoResumen[]
  /** Sin el consentimiento del paciente no se agregan. */
  puedeAgregar: boolean
  onCambio: () => void
  onSesionVencida: () => void
}

/** Tratamientos en la ficha odontológica (CU 14, RF-58). */
export default function TratamientosDelPaciente({
  idToken,
  negocioId,
  clienteId,
  tratamientos,
  puedeAgregar,
  onCambio,
  onSesionVencida,
}: Props) {
  const [agregando, setAgregando] = useState(false)

  return (
    <>
      <h3>Tratamientos</h3>
      {tratamientos.length === 0 && <p>No hay tratamientos registrados.</p>}
      <ListaTratamientos negocioId={negocioId} tratamientos={tratamientos} />
      {agregando ? (
        <TratamientoForm
          titulo="Nuevo tratamiento"
          guardar={async (datos) => {
            await crearTratamiento(idToken, negocioId, clienteId, datos)
            setAgregando(false)
            onCambio()
          }}
          onCerrar={() => setAgregando(false)}
          onSesionVencida={onSesionVencida}
        />
      ) : (
        puedeAgregar && (
          <p className="acciones">
            <button onClick={() => setAgregando(true)}>Agregar tratamiento</button>
          </p>
        )
      )}
    </>
  )
}
