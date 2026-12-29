import { useEffect, useState, type ReactNode } from 'react'
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router'
import Agenda from '../agenda/Agenda'
import PendientesCierre from '../agenda/PendientesCierre'
import { SesionVencidaError, type Perfil } from '../auth/api'
import Clientes from '../clientes/Clientes'
import FichaCliente from '../clientes/FichaCliente'
import AltaNegocio from './AltaNegocio'
import { crearNegocio, listarNegocios, type DatosNuevoNegocio, type Negocio } from './api'
import { crearNegocioDesdeBorrador } from './borrador'
import EditarNegocio from './EditarNegocio'
import PanelNegocio from './PanelNegocio'
import Servicios from './Servicios'
import Bloqueos from '../bloqueos/Bloqueos'
import TurnosAResolver from '../agenda/TurnosAResolver'
import Finanzas from '../finanzas/Finanzas'
import Empleados from '../empleados/Empleados'
import Notificaciones from '../notificaciones/Notificaciones'
import FichaOdontologica from '../odontologia/FichaOdontologica'
import DetallePresupuesto from '../odontologia/DetallePresupuesto'
import Presupuestos from '../odontologia/Presupuestos'
import TratamientoDetalle from '../odontologia/TratamientoDetalle'
import Tratamientos from '../odontologia/Tratamientos'
import { puedeUsar } from './paneles'
import type { Errores } from './validacion'
import './negocios.css'

interface Props {
  idToken: string
  perfil: Perfil
  onSesionVencida: () => void
  onCerrarSesion: () => void
}

/**
 * Resuelve el negocio de la ruta entre los negocios del usuario y comprueba
 * que pueda usar la pantalla: con `panel`, que tenga ese panel (RF-55); con
 * `soloDueno`, que sea el dueño. El backend lo vuelve a controlar (RNF-6).
 */
function ConNegocio({
  negocios,
  panel,
  soloDueno = false,
  children,
}: {
  negocios: Negocio[]
  panel?: string
  soloDueno?: boolean
  children: (negocio: Negocio) => ReactNode
}) {
  const { negocioId } = useParams()
  const negocio = negocios.find((n) => n.id === negocioId)
  if (!negocio) {
    return (
      <p role="alert">
        No encontramos ese negocio. <Link to="/">Volver al inicio</Link>
      </p>
    )
  }
  const permitido =
    (negocio.rol === 'DUENO' || !soloDueno) && (!panel || puedeUsar(negocio, panel))
  if (!permitido) {
    return (
      <p role="alert">
        No tenés permiso para esta sección del negocio.{' '}
        <Link to={`/negocios/${negocio.id}`}>Volver al panel</Link>
      </p>
    )
  }
  return children(negocio)
}

/** Área privada: alta de negocios, selector del negocio activo y paneles. */
export default function AreaNegocios({
  idToken,
  perfil,
  onSesionVencida,
  onCerrarSesion,
}: Props) {
  const [negocios, setNegocios] = useState<Negocio[] | null>(null)
  const [fallo, setFallo] = useState(false)
  /** CU 23 (10a): datos del borrador que no se pudieron registrar. */
  const [precargado, setPrecargado] = useState<{
    datos: DatosNuevoNegocio
    errores: Errores
  } | null>(null)
  /** A dónde ir desde "/" al cargar: el negocio recién creado o el alta precargada. */
  const [destino, setDestino] = useState<string | null>(null)
  const navegar = useNavigate()
  const { pathname } = useLocation()

  useEffect(() => {
    let cancelado = false
    // CU 23, paso 10: si el usuario configuró un negocio antes de tener cuenta,
    // se crea ahora y después se cargan todos sus negocios.
    crearNegocioDesdeBorrador(idToken)
      .then(async (resultado) => ({ resultado, lista: await listarNegocios(idToken) }))
      .then(({ resultado, lista }) => {
        if (cancelado) return
        if (resultado.tipo === 'creado') {
          setDestino(`/negocios/${resultado.negocio.id}`)
        } else if (resultado.tipo === 'rechazado') {
          setPrecargado({ datos: resultado.datos, errores: resultado.errores })
          setDestino('/negocios/nuevo')
        }
        setNegocios(lista)
      })
      .catch((error: unknown) => {
        if (cancelado) return
        if (error instanceof SesionVencidaError) {
          onSesionVencida()
        } else {
          setFallo(true)
        }
      })
    return () => {
      cancelado = true
    }
  }, [idToken, onSesionVencida])

  const idActivo = /^\/negocios\/([^/]+)/.exec(pathname)?.[1]
  const activo = negocios?.find((n) => n.id === idActivo)
  /** RF-56: los negocios propios, separados de aquellos donde trabaja. */
  const propios = negocios?.filter((n) => n.rol === 'DUENO') ?? []
  const comoEmpleado = negocios?.filter((n) => n.rol === 'EMPLEADO') ?? []
  const opciones = (lista: Negocio[]) =>
    lista.map((negocio) => (
      <option key={negocio.id} value={negocio.id}>
        {negocio.nombre}
      </option>
    ))

  return (
    <main className="area">
      <header className="area-cabecera">
        <span>Hola, {perfil.nombre}</span>
        <button onClick={onCerrarSesion}>Cerrar sesión</button>
      </header>

      {negocios && negocios.length > 0 && (
        <nav className="selector">
          <label>
            Negocio activo
            <select
              value={activo?.id ?? ''}
              onChange={(evento) => void navegar(`/negocios/${evento.target.value}`)}
            >
              {!activo && <option value="">Seleccioná un negocio</option>}
              {comoEmpleado.length === 0 ? (
                opciones(propios)
              ) : (
                <>
                  {propios.length > 0 && (
                    <optgroup label="Mis negocios">{opciones(propios)}</optgroup>
                  )}
                  <optgroup label="Donde trabajo">{opciones(comoEmpleado)}</optgroup>
                </>
              )}
            </select>
          </label>
          <Link to="/negocios/nuevo">Registrar otro negocio</Link>
        </nav>
      )}

      {fallo && (
        <p role="alert">No pudimos cargar tus negocios. Probá de nuevo en unos minutos.</p>
      )}
      {!fallo && !negocios && <p>Cargando tus negocios…</p>}
      {negocios && (
        <Routes>
          <Route
            path="/"
            element={
              <Navigate
                replace
                to={
                  destino ??
                  (negocios.length > 0 ? `/negocios/${negocios[0].id}` : '/negocios/nuevo')
                }
              />
            }
          />
          <Route
            path="/negocios/nuevo"
            element={
              <AltaNegocio
                key={precargado ? 'precargado' : 'nuevo'}
                datosIniciales={precargado?.datos}
                erroresIniciales={precargado?.errores}
                textoConfirmar="Registrar negocio"
                onSesionVencida={onSesionVencida}
                onConfirmar={async (datos) => {
                  const negocio = await crearNegocio(idToken, datos)
                  setPrecargado(null)
                  setNegocios([...negocios, negocio])
                  void navegar(`/negocios/${negocio.id}`)
                }}
              />
            }
          />
          <Route
            path="/negocios/:negocioId"
            element={
              <ConNegocio negocios={negocios}>
                {(negocio) => <PanelNegocio idToken={idToken} negocio={negocio} />}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/datos"
            element={
              <ConNegocio negocios={negocios} soloDueno>
                {(negocio) => (
                  <EditarNegocio
                    key={negocio.id}
                    idToken={idToken}
                    negocio={negocio}
                    onSesionVencida={onSesionVencida}
                    onGuardado={(guardado) => {
                      setNegocios(
                        negocios.map((n) => (n.id === guardado.id ? guardado : n)),
                      )
                      void navegar(`/negocios/${guardado.id}`)
                    }}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/agenda"
            element={
              <ConNegocio negocios={negocios} panel="agenda">
                {(negocio) => (
                  <Agenda
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                    verClientes={puedeUsar(negocio, 'clientes')}
                    verServicios={puedeUsar(negocio, 'servicios')}
                    esDueno={negocio.rol === 'DUENO'}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/turnos-a-resolver"
            element={
              <ConNegocio negocios={negocios} panel="agenda">
                {(negocio) => (
                  <TurnosAResolver
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                    verClientes={puedeUsar(negocio, 'clientes')}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/bloqueos"
            element={
              <ConNegocio negocios={negocios} soloDueno>
                {(negocio) => (
                  <Bloqueos
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/pendientes-cierre"
            element={
              <ConNegocio negocios={negocios} panel="agenda">
                {(negocio) => (
                  <PendientesCierre
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                    verClientes={puedeUsar(negocio, 'clientes')}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/clientes"
            element={
              <ConNegocio negocios={negocios} panel="clientes">
                {(negocio) => (
                  <Clientes
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/clientes/:clienteId"
            element={
              <ConNegocio negocios={negocios} panel="clientes">
                {(negocio) => (
                  <FichaCliente
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                    verFichaOdontologica={puedeUsar(negocio, 'tratamientos')}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/tratamientos"
            element={
              <ConNegocio negocios={negocios} panel="tratamientos">
                {(negocio) => (
                  <Tratamientos
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/presupuestos"
            element={
              <ConNegocio negocios={negocios} panel="presupuestos">
                {(negocio) => (
                  <Presupuestos
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/presupuestos/:tratamientoId"
            element={
              <ConNegocio negocios={negocios} panel="presupuestos">
                {(negocio) => (
                  <DetallePresupuesto
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                    verTratamientos={puedeUsar(negocio, 'tratamientos')}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/tratamientos/:tratamientoId"
            element={
              <ConNegocio negocios={negocios} panel="tratamientos">
                {(negocio) => (
                  <TratamientoDetalle
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                    puedeAgendar={puedeUsar(negocio, 'agenda')}
                    verPresupuesto={puedeUsar(negocio, 'presupuestos')}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/tratamientos/pacientes/:clienteId"
            element={
              <ConNegocio negocios={negocios} panel="tratamientos">
                {(negocio) => (
                  <FichaOdontologica
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                    verClientes={puedeUsar(negocio, 'clientes')}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/finanzas"
            element={
              <ConNegocio negocios={negocios} panel="finanzas">
                {(negocio) => (
                  <Finanzas
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/servicios"
            element={
              <ConNegocio negocios={negocios} panel="servicios">
                {(negocio) => (
                  <Servicios
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    horarioNegocio={negocio.horarioDisponible ?? {}}
                    esDueno={negocio.rol === 'DUENO'}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/notificaciones"
            element={
              <ConNegocio negocios={negocios} panel="agenda">
                {(negocio) => (
                  <Notificaciones
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route
            path="/negocios/:negocioId/empleados"
            element={
              <ConNegocio negocios={negocios} soloDueno>
                {(negocio) => (
                  <Empleados
                    key={negocio.id}
                    idToken={idToken}
                    negocioId={negocio.id}
                    horarioNegocio={negocio.horarioDisponible ?? {}}
                    onSesionVencida={onSesionVencida}
                  />
                )}
              </ConNegocio>
            }
          />
          <Route path="*" element={<Navigate replace to="/" />} />
        </Routes>
      )}
    </main>
  )
}
