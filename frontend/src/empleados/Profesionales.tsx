import { useEffect, useState, type FormEvent } from 'react'
import { SesionVencidaError } from '../auth/api'
import {
  DatosInvalidosError,
  listarServicios,
  OperacionRechazadaError,
  type Horario,
  type Servicio,
} from '../negocios/api'
import HorarioEditor from '../negocios/HorarioEditor'
import { errorEnSemana, resumenSemana } from '../negocios/horarios'
import type { Errores } from '../negocios/validacion'
import { Link } from 'react-router'
import { conTurnosFuturos, guardarProfesional, listarProfesionales, type Profesional } from './api'

interface Props {
  idToken: string
  negocioId: string
  horarioNegocio: Horario
  onSesionVencida: () => void
}

const ERROR_GENERAL = 'No pudimos completar la operación. Probá de nuevo en unos minutos.'

/** Quién atiende turnos, con qué nombre y qué servicios realiza (CU 24, RF-101). */
export default function Profesionales({
  idToken,
  negocioId,
  horarioNegocio,
  onSesionVencida,
}: Props) {
  const [profesionales, setProfesionales] = useState<Profesional[] | null>(null)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [edicion, setEdicion] = useState<Profesional | null>(null)
  const [errores, setErrores] = useState<Errores>({})
  /** Profesional con turnos futuros: no se puede desmarcar (RF-107). */
  const [porResolver, setPorResolver] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    Promise.all([listarProfesionales(idToken, negocioId), listarServicios(idToken, negocioId)])
      .then(([losProfesionales, losServicios]) => {
        if (cancelado) return
        setProfesionales(losProfesionales)
        setServicios(losServicios)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) onSesionVencida()
        else setErrores({ general: ERROR_GENERAL })
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, onSesionVencida])

  async function guardar(evento: FormEvent) {
    evento.preventDefault()
    if (!edicion) return
    setErrores({})
    setPorResolver(null)
    const errorHorario = edicion.horario ? errorEnSemana(edicion.horario) : null
    if (errorHorario) {
      setErrores({ horario: errorHorario })
      return
    }
    try {
      const guardado = await guardarProfesional(idToken, negocioId, edicion.id, {
        atiende: edicion.atiende,
        nombreVisible: edicion.nombreVisible,
        todosLosServicios: edicion.todosLosServicios,
        horario: edicion.horario,
        ...(edicion.todosLosServicios ? {} : { servicioIds: edicion.servicioIds }),
      })
      setProfesionales((actuales) =>
        (actuales ?? []).map((p) => (p.id === guardado.id ? guardado : p)),
      )
      setEdicion(null)
      setAviso(`Guardaste los datos de ${guardado.nombreVisible}.`)
    } catch (causa) {
      if (causa instanceof SesionVencidaError) onSesionVencida()
      else if (causa instanceof DatosInvalidosError)
        setErrores(Object.fromEntries(causa.campos.map((c) => [c.campo, c.mensaje])))
      else if (causa instanceof OperacionRechazadaError) {
        setErrores({ general: causa.message })
        setPorResolver(conTurnosFuturos(causa.detalle))
      } else setErrores({ general: ERROR_GENERAL })
    }
  }

  function serviciosDe(profesional: Profesional): string {
    if (profesional.todosLosServicios) return 'Todos los servicios'
    const nombres = servicios
      .filter((s) => profesional.servicioIds.includes(s.id))
      .map((s) => s.nombre)
    return nombres.length > 0 ? nombres.join(', ') : 'Ningún servicio'
  }

  function alternarServicio(id: string, elegido: boolean) {
    if (!edicion) return
    setEdicion({
      ...edicion,
      servicioIds: elegido
        ? [...edicion.servicioIds, id]
        : edicion.servicioIds.filter((s) => s !== id),
    })
  }

  return (
    <div>
      <h3>Quién atiende turnos</h3>
      {aviso && (
        <p role="status" className="aviso">
          {aviso}
        </p>
      )}
      {!edicion && errores.general && (
        <p role="alert" className="error">
          {errores.general}
        </p>
      )}
      {!profesionales && !errores.general && <p>Cargando…</p>}
      {profesionales && !profesionales.some((p) => p.atiende) && (
        <p className="aviso">Nadie atiende turnos en este momento. Marcá al menos a una persona.</p>
      )}

      <ul className="lista">
        {profesionales?.map((profesional) => (
          <li key={profesional.id}>
            <span>
              <strong>{profesional.nombreVisible}</strong>
              {profesional.esDueno && ' · Dueño del negocio'}
              <span className="detalle-turno">
                {profesional.atiende
                  ? `Atiende turnos · ${serviciosDe(profesional)}`
                  : 'No atiende turnos'}
              </span>
              {profesional.atiende && profesional.horario && (
                <span className="detalle-turno">
                  Horario propio: {resumenSemana(profesional.horario)}
                </span>
              )}
              {profesional.nombre !== profesional.nombreVisible && (
                <span className="detalle-turno">Cuenta: {profesional.nombre}</span>
              )}
            </span>

            {edicion?.id === profesional.id ? (
              <form
                className="formulario edicion-permisos"
                onSubmit={(e) => void guardar(e)}
                noValidate
              >
                <label className="opcion-panel">
                  <input
                    type="checkbox"
                    checked={edicion.atiende}
                    onChange={(e) => setEdicion({ ...edicion, atiende: e.target.checked })}
                  />
                  Atiende turnos
                </label>
                <label>
                  Nombre visible
                  <input
                    maxLength={100}
                    value={edicion.nombreVisible}
                    onChange={(e) => setEdicion({ ...edicion, nombreVisible: e.target.value })}
                  />
                  <span className="detalle">Es el nombre que van a ver tus clientes.</span>
                  {errores.nombreVisible && (
                    <span role="alert" className="error">
                      {errores.nombreVisible}
                    </span>
                  )}
                </label>
                <fieldset>
                  <legend>Servicios que realiza</legend>
                  <label className="opcion-panel">
                    <input
                      type="radio"
                      name={`servicios-${profesional.id}`}
                      checked={edicion.todosLosServicios}
                      onChange={() => setEdicion({ ...edicion, todosLosServicios: true })}
                    />
                    Todos, incluidos los que agregues después
                  </label>
                  <label className="opcion-panel">
                    <input
                      type="radio"
                      name={`servicios-${profesional.id}`}
                      checked={!edicion.todosLosServicios}
                      onChange={() => setEdicion({ ...edicion, todosLosServicios: false })}
                    />
                    Solo algunos
                  </label>
                  {!edicion.todosLosServicios && (
                    <div className="servicios-elegidos">
                      {servicios.length === 0 && <p>Todavía no registraste servicios.</p>}
                      {servicios.map((servicio) => (
                        <label key={servicio.id} className="opcion-panel">
                          <input
                            type="checkbox"
                            checked={edicion.servicioIds.includes(servicio.id)}
                            onChange={(e) => alternarServicio(servicio.id, e.target.checked)}
                          />
                          {servicio.nombre}
                        </label>
                      ))}
                    </div>
                  )}
                  {errores.servicioIds && (
                    <span role="alert" className="error">
                      {errores.servicioIds}
                    </span>
                  )}
                </fieldset>
                <fieldset>
                  <legend>Horario</legend>
                  <label className="opcion-panel">
                    <input
                      type="radio"
                      name={`horario-${profesional.id}`}
                      checked={edicion.horario === null}
                      onChange={() => setEdicion({ ...edicion, horario: null })}
                    />
                    El del negocio o el de cada servicio
                  </label>
                  <label className="opcion-panel">
                    <input
                      type="radio"
                      name={`horario-${profesional.id}`}
                      checked={edicion.horario !== null}
                      onChange={() =>
                        setEdicion({ ...edicion, horario: profesional.horario ?? horarioNegocio })
                      }
                    />
                    Horario propio
                  </label>
                  {edicion.horario && (
                    <>
                      <p className="detalle">
                        Atiende solo cuando este horario coincide con el del servicio o el del
                        negocio.
                      </p>
                      <HorarioEditor
                        horario={edicion.horario}
                        onChange={(horario) => setEdicion({ ...edicion, horario })}
                      />
                    </>
                  )}
                  {errores.horario && (
                    <span role="alert" className="error">
                      {errores.horario}
                    </span>
                  )}
                </fieldset>
                {errores.general && (
                  <span role="alert" className="error">
                    {errores.general}{' '}
                    {porResolver && (
                      <Link to={`/negocios/${negocioId}/turnos-a-resolver?profesional=${porResolver}`}>
                        Ver los turnos
                      </Link>
                    )}
                  </span>
                )}
                <div className="acciones">
                  <button type="submit">Guardar</button>
                  <button
                    type="button"
                    onClick={() => {
                      setEdicion(null)
                      setErrores({})
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <span className="acciones">
                <button
                  aria-label={`Editar a ${profesional.nombreVisible}`}
                  onClick={() => {
                    setEdicion(profesional)
                    setErrores({})
                    setAviso(null)
                  }}
                >
                  Editar
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
