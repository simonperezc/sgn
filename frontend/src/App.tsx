import { useCallback, useEffect, useState } from 'react'
import { useAuth } from 'react-oidc-context'
import { Route, Routes, useLocation } from 'react-router'
import {
  ConsentimientoRequeridoError,
  SesionVencidaError,
  sincronizarPerfil,
  type Perfil,
} from './auth/api'
import { cerrarSesion } from './auth/cerrar-sesion'
import ClausulaConsentimiento from './consentimiento/ClausulaConsentimiento'
import PaginaInicial from './inicio/PaginaInicial'
import AreaNegocios from './negocios/AreaNegocios'
import Reserva from './reserva/Reserva'
import ResultadoPago from './reserva/ResultadoPago'
import {
  borrarConsentimientoPendiente,
  guardarConsentimientoPendiente,
  leerConsentimientoPendiente,
} from './consentimiento/pendiente'

const AVISO_RECHAZO =
  'No podés crear una cuenta sin aceptar la cláusula de consentimiento. No se guardó ningún dato tuyo.'

export default function App() {
  const auth = useAuth()
  const { pathname } = useLocation()
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  /** Mostrar la cláusula antes de registrarse (sin sesión) o al primer ingreso. */
  const [mostrarClausula, setMostrarClausula] = useState(false)

  /** Consentimiento a vincular al crear el perfil (pendiente si se volvió de Cognito). */
  const [consentimientoId, setConsentimientoId] = useState<string | undefined>(
    leerConsentimientoPendiente,
  )

  const idToken = auth.user?.id_token

  /** CP-S2-22: token rechazado por el backend → pedir iniciar sesión de nuevo. */
  const sesionVencida = useCallback(() => {
    setPerfil(null)
    void auth.removeUser().then(() => {
      setAviso('Tu sesión venció. Iniciá sesión nuevamente.')
    })
  }, [auth])

  useEffect(() => {
    if (auth.error) console.error('[auth]', auth.error)
  }, [auth.error])

  useEffect(() => {
    if (!idToken) return
    let cancelado = false
    sincronizarPerfil(idToken, consentimientoId)
      .then((datos) => {
        if (cancelado) return
        borrarConsentimientoPendiente()
        setPerfil(datos)
        setMostrarClausula(false)
      })
      .catch(async (error: unknown) => {
        if (cancelado) return
        if (error instanceof ConsentimientoRequeridoError) {
          // Se registró sin pasar por nuestra cláusula: se pide antes de seguir.
          borrarConsentimientoPendiente()
          setMostrarClausula(true)
        } else if (error instanceof SesionVencidaError) {
          // CP-S2-22: token rechazado por el backend → pedir iniciar sesión de nuevo.
          await auth.removeUser()
          setAviso('Tu sesión venció. Iniciá sesión nuevamente.')
        } else {
          setAviso('No pudimos cargar tu perfil. Probá de nuevo en unos minutos.')
        }
      })
    return () => {
      cancelado = true
    }
  }, [idToken, consentimientoId, auth])

  // CU 7: el formulario de reserva es público; no depende de la sesión.
  if (pathname.startsWith('/reservar/')) {
    return (
      <Routes>
        <Route path="/reservar/:negocioId" element={<Reserva />} />
        <Route path="/reservar/:negocioId/resultado" element={<ResultadoPago />} />
      </Routes>
    )
  }

  if (auth.isLoading) {
    return <p>Cargando…</p>
  }

  if (auth.error) {
    // RNF-31: sin detalles técnicos y sin conceder acceso. Puede ser Cognito
    // caído o una sesión guardada en el navegador que no se puede leer.
    return (
      <main>
        <p>No pudimos conectar con el inicio de sesión. Volvé a intentarlo en unos minutos.</p>
        <button
          onClick={() => {
            void auth.removeUser().then(() => auth.signinRedirect())
          }}
        >
          Reintentar
        </button>
      </main>
    )
  }

  if (!auth.isAuthenticated) {
    if (mostrarClausula) {
      // CU 1, paso 2: cláusula antes de ir al registro de Cognito.
      return (
        <main>
          <ClausulaConsentimiento
            onAceptado={(consentimientoId) => {
              guardarConsentimientoPendiente(consentimientoId)
              void auth.signinRedirect()
            }}
            onRechazar={() => {
              setMostrarClausula(false)
              setAviso(AVISO_RECHAZO)
            }}
          />
        </main>
      )
    }
    // Página inicial pública: plantillas y registro convencional (CU 1 y CU 23).
    return (
      <PaginaInicial
        aviso={aviso}
        onIniciarSesion={() => void auth.signinRedirect()}
        onCrearCuenta={() => {
          setAviso(null)
          setMostrarClausula(true)
        }}
      />
    )
  }

  if (mostrarClausula) {
    // Primer ingreso sin consentimiento: no se crea el perfil hasta aceptar.
    return (
      <main>
        <ClausulaConsentimiento
          onAceptado={setConsentimientoId}
          onRechazar={() => {
            setMostrarClausula(false)
            void auth.removeUser().then(() => setAviso(AVISO_RECHAZO))
          }}
        />
      </main>
    )
  }

  if (perfil && idToken) {
    return (
      <AreaNegocios
        idToken={idToken}
        perfil={perfil}
        onSesionVencida={sesionVencida}
        onCerrarSesion={() => void cerrarSesion(auth)}
      />
    )
  }

  return (
    <main>
      <h1>Sistema de gestión de negocios</h1>
      {aviso && <p role="alert">{aviso}</p>}
      <p>Cargando tu perfil…</p>
      <button onClick={() => void cerrarSesion(auth)}>Cerrar sesión</button>
    </main>
  )
}