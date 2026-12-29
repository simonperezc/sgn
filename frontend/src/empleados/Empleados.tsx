import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { DatosInvalidosError, OperacionRechazadaError, type Horario } from '../negocios/api'
import { nombresDePaneles } from '../negocios/paneles'
import {
  agregarEmpleado,
  cambiarPanelesDefecto,
  cambiarPanelesEmpleado,
  conTurnosFuturos,
  obtenerPanelEmpleados,
  quitarEmpleado,
  type Empleado,
  type PanelEmpleados,
} from './api'
import Profesionales from './Profesionales'
import SelectorPaneles from './SelectorPaneles'

interface Props {
  idToken: string
  negocioId: string
  horarioNegocio: Horario
  onSesionVencida: () => void
}

const ERROR_GENERAL = 'No pudimos completar la operación. Probá de nuevo en unos minutos.'

/** Lo que se está editando de un empleado: usa los por defecto o los elegidos. */
interface Edicion {
  empleadoId: string
  porDefecto: boolean
  paneles: string[]
}

/** Panel de empleados (CU 13): alta por correo, permisos y baja. Solo el dueño. */
export default function Empleados({ idToken, negocioId, horarioNegocio, onSesionVencida }: Props) {
  const [panel, setPanel] = useState<PanelEmpleados | null>(null)
  const [correo, setCorreo] = useState('')
  const [errorCorreo, setErrorCorreo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Profesional con turnos futuros que impiden la baja (RF-107). */
  const [porResolver, setPorResolver] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [defecto, setDefecto] = useState<string[]>([])
  const [edicion, setEdicion] = useState<Edicion | null>(null)
  const [aQuitar, setAQuitar] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    obtenerPanelEmpleados(idToken, negocioId)
      .then((datos) => {
        if (cancelado) return
        setPanel(datos)
        setDefecto(datos.panelesDefecto)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else if (causa instanceof OperacionRechazadaError) setError(causa.message)
        else setError(ERROR_GENERAL)
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, onSesionVencida])

  function mostrarError(causa: unknown) {
    if (causa instanceof SesionVencidaError) onSesionVencida()
    else if (causa instanceof DatosInvalidosError) setError(causa.campos[0]?.mensaje ?? ERROR_GENERAL)
    else if (causa instanceof OperacionRechazadaError) {
      setError(causa.message)
      setPorResolver(conTurnosFuturos(causa.detalle))
    } else setError(ERROR_GENERAL)
  }

  function reemplazar(empleado: Empleado) {
    setPanel((actual) =>
      actual && {
        ...actual,
        empleados: actual.empleados.map((e) => (e.id === empleado.id ? empleado : e)),
      },
    )
  }

  function limpiarMensajes() {
    setPorResolver(null)
    setError(null)
    setErrorCorreo(null)
    setAviso(null)
  }

  async function agregar(evento: FormEvent) {
    evento.preventDefault()
    limpiarMensajes()
    try {
      const empleado = await agregarEmpleado(idToken, negocioId, correo)
      setPanel((actual) =>
        actual && {
          ...actual,
          empleados: [...actual.empleados, empleado].sort((a, b) =>
            a.nombre.localeCompare(b.nombre, 'es'),
          ),
        },
      )
      setCorreo('')
      setAviso(
        `Agregaste a ${empleado.nombre}. Ve los paneles por defecto: ${nombresDePaneles(
          empleado.panelesEfectivos,
        )}.`,
      )
    } catch (causa) {
      if (causa instanceof DatosInvalidosError) {
        setErrorCorreo(causa.campos.find((c) => c.campo === 'correo')?.mensaje ?? ERROR_GENERAL)
      } else if (causa instanceof OperacionRechazadaError) {
        setErrorCorreo(causa.message)
      } else {
        mostrarError(causa)
      }
    }
  }

  async function guardarDefecto() {
    limpiarMensajes()
    try {
      const datos = await cambiarPanelesDefecto(idToken, negocioId, defecto)
      setPanel(datos)
      setDefecto(datos.panelesDefecto)
      setAviso('Guardaste los paneles por defecto.')
    } catch (causa) {
      mostrarError(causa)
    }
  }

  async function guardarEmpleado() {
    if (!edicion) return
    limpiarMensajes()
    try {
      const empleado = await cambiarPanelesEmpleado(
        idToken,
        negocioId,
        edicion.empleadoId,
        edicion.porDefecto ? null : edicion.paneles,
      )
      reemplazar(empleado)
      setEdicion(null)
      setAviso(`Guardaste los permisos de ${empleado.nombre}.`)
    } catch (causa) {
      mostrarError(causa)
    }
  }

  async function quitar(empleado: Empleado) {
    limpiarMensajes()
    try {
      await quitarEmpleado(idToken, negocioId, empleado.id)
      setPanel((actual) =>
        actual && { ...actual, empleados: actual.empleados.filter((e) => e.id !== empleado.id) },
      )
      setAQuitar(null)
      setAviso(`${empleado.nombre} ya no tiene acceso al negocio.`)
    } catch (causa) {
      mostrarError(causa)
    }
  }

  return (
    <section className="empleados">
      <h2>Empleados</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
      </p>
      {error && !porResolver && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {aviso && (
        <p role="status" className="aviso">
          {aviso}
        </p>
      )}
      {!panel && !error && <p>Cargando…</p>}

      {panel && (
        <>
          <form className="formulario" onSubmit={(e) => void agregar(e)} noValidate>
            <h3>Agregar un empleado</h3>
            <label>
              Correo electrónico
              <input
                type="email"
                autoComplete="off"
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
              />
              <span className="detalle">
                Tiene que tener una cuenta en el sistema y haber ingresado al menos una vez.
              </span>
              {errorCorreo && (
                <span role="alert" className="error">
                  {errorCorreo}
                </span>
              )}
            </label>
            <div className="acciones">
              <button type="submit">Agregar</button>
            </div>
          </form>

          <h3>Tus empleados</h3>
          {panel.empleados.length === 0 && <p>Todavía no agregaste empleados.</p>}
          <ul className="lista">
            {panel.empleados.map((empleado) => (
              <li key={empleado.id}>
                <span>
                  <strong>{empleado.nombre}</strong> · {empleado.correo}
                  <span className="detalle-turno">
                    Ve: {nombresDePaneles(empleado.panelesEfectivos)}
                    {empleado.paneles === null && ' (por defecto)'}
                  </span>
                </span>

                {edicion?.empleadoId === empleado.id ? (
                  <div className="formulario edicion-permisos">
                    <label className="opcion-panel">
                      <input
                        type="radio"
                        name={`permisos-${empleado.id}`}
                        checked={edicion.porDefecto}
                        onChange={() => setEdicion({ ...edicion, porDefecto: true })}
                      />
                      Usar los paneles por defecto
                    </label>
                    <label className="opcion-panel">
                      <input
                        type="radio"
                        name={`permisos-${empleado.id}`}
                        checked={!edicion.porDefecto}
                        onChange={() => setEdicion({ ...edicion, porDefecto: false })}
                      />
                      Elegir los paneles de este empleado
                    </label>
                    <SelectorPaneles
                      leyenda={`Paneles de ${empleado.nombre}`}
                      asignables={panel.panelesAsignables}
                      elegidos={edicion.porDefecto ? panel.panelesDefecto : edicion.paneles}
                      deshabilitado={edicion.porDefecto}
                      onCambio={(paneles) => setEdicion({ ...edicion, paneles })}
                    />
                    <div className="acciones">
                      <button type="button" className="boton-principal" onClick={() => void guardarEmpleado()}>
                        Guardar permisos
                      </button>
                      <button type="button" onClick={() => setEdicion(null)}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : aQuitar === empleado.id ? (
                  <span className="acciones">
                    ¿Quitar a {empleado.nombre}? Pierde el acceso al negocio.
                    <button onClick={() => void quitar(empleado)}>Sí, quitar</button>
                    <button onClick={() => setAQuitar(null)}>No</button>
                    {porResolver && (
                      <span role="alert" className="error">
                        {error}{' '}
                        <Link to={`/negocios/${negocioId}/turnos-a-resolver?profesional=${porResolver}`}>
                          Ver los turnos
                        </Link>
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="acciones">
                    <button
                      onClick={() => {
                        limpiarMensajes()
                        setEdicion({
                          empleadoId: empleado.id,
                          porDefecto: empleado.paneles === null,
                          paneles: empleado.panelesEfectivos,
                        })
                      }}
                    >
                      Permisos
                    </button>
                    <button onClick={() => setAQuitar(empleado.id)}>Quitar</button>
                  </span>
                )}
              </li>
            ))}
          </ul>

          {/* Se vuelve a cargar cuando se agrega o se quita un empleado. */}
          <Profesionales
            key={panel.empleados.map((e) => e.id).join()}
            idToken={idToken}
            negocioId={negocioId}
            horarioNegocio={horarioNegocio}
            onSesionVencida={onSesionVencida}
          />

          <div className="formulario">
            <h3>Paneles por defecto</h3>
            <p className="detalle">
              Los ven los empleados que no tienen paneles elegidos uno por uno.
            </p>
            <SelectorPaneles
              leyenda="Paneles por defecto"
              asignables={panel.panelesAsignables}
              elegidos={defecto}
              onCambio={setDefecto}
            />
            <div className="acciones">
              <button type="button" className="boton-principal" onClick={() => void guardarDefecto()}>
                Guardar paneles por defecto
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
