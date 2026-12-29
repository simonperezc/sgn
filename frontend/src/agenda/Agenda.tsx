import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SesionVencidaError } from '../auth/api'
import { listarServicios, OperacionRechazadaError, type Servicio } from '../negocios/api'
import {
  avisoAlCliente,
  cancelarTurno,
  estadoDePago,
  listarProfesionalesAgenda,
  listarTurnos,
  type ProfesionalesAgenda,
  type Turno,
} from './api'
import { fechaLarga, hoy, sumarDias } from './fechas'
import AccionesCierre from './AccionesCierre'
import AvisoAResolver from './AvisoAResolver'
import NombreCliente from './NombreCliente'
import TurnoForm from './TurnoForm'

interface Props {
  idToken: string
  negocioId: string
  onSesionVencida: () => void
  /** Sin el panel de clientes no se enlaza la ficha (CP-S5-15). */
  verClientes: boolean
  /** Sin el panel de servicios no se enlaza su pantalla. */
  verServicios: boolean
  /** Los cierres y las ausencias los registra solo el dueño (CU 25). */
  esDueno: boolean
}

type Modo = { tipo: 'nuevo' } | { tipo: 'editar'; turno: Turno } | null

const ERROR_GENERAL = 'No pudimos cargar la agenda. Probá de nuevo en unos minutos.'

/** Agenda diaria del negocio: alta, edición y cancelación (CU 5 y 6), cierre y cobro (CU 22). */
export default function Agenda({
  idToken,
  negocioId,
  onSesionVencida,
  verClientes,
  verServicios,
  esDueno,
}: Props) {
  const [fecha, setFecha] = useState(hoy())
  const [turnos, setTurnos] = useState<Turno[] | null>(null)
  const [servicios, setServicios] = useState<Servicio[] | null>(null)
  const [equipo, setEquipo] = useState<ProfesionalesAgenda | null>(null)
  /** Vacío: todas las agendas (RF-105). */
  const [filtro, setFiltro] = useState('')
  const [modo, setModo] = useState<Modo>(null)
  const [aCancelar, setACancelar] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelado = false
    Promise.all([
      listarTurnos(idToken, negocioId, fecha, filtro),
      listarServicios(idToken, negocioId),
      listarProfesionalesAgenda(idToken, negocioId),
    ])
      .then(([delDia, ofrecidos, elEquipo]) => {
        if (cancelado) return
        setTurnos(delDia)
        setServicios(ofrecidos)
        setEquipo(elEquipo)
      })
      .catch((causa: unknown) => {
        if (cancelado) return
        if (causa instanceof SesionVencidaError) {
          onSesionVencida()
        } else {
          setError(ERROR_GENERAL)
        }
      })
    return () => {
      cancelado = true
    }
  }, [idToken, negocioId, fecha, filtro, version, onSesionVencida])

  async function cancelar(turnoId: string) {
    setError(null)
    try {
      await cancelarTurno(idToken, negocioId, turnoId)
      setACancelar(null)
      setVersion((v) => v + 1)
    } catch (causa) {
      if (causa instanceof SesionVencidaError) {
        onSesionVencida()
      } else {
        setError(
          causa instanceof OperacionRechazadaError
            ? causa.message
            : 'No pudimos cancelar el turno. Probá de nuevo en unos minutos.',
        )
      }
    }
  }

  const variosProfesionales =
    equipo !== null && !equipo.agendaPropia && equipo.profesionales.length > 1
  const sinServicios = servicios !== null && servicios.length === 0

  return (
    <section>
      <h2>Agenda</h2>
      <p>
        <Link to={`/negocios/${negocioId}`}>Volver al panel</Link>
        {esDueno && (
          <>
            {' · '}
            <Link to={`/negocios/${negocioId}/bloqueos`}>Cierres y ausencias</Link>
          </>
        )}
      </p>
      <AvisoAResolver idToken={idToken} negocioId={negocioId} />

      <div className="navegacion-dia">
        <button aria-label="Día anterior" onClick={() => setFecha(sumarDias(fecha, -1))}>
          ←
        </button>
        <input
          type="date"
          aria-label="Fecha de la agenda"
          value={fecha}
          onChange={(e) => e.target.value && setFecha(e.target.value)}
        />
        <button aria-label="Día siguiente" onClick={() => setFecha(sumarDias(fecha, 1))}>
          →
        </button>
      </div>
      <p className="fecha-larga">{fechaLarga(fecha)}</p>

      {variosProfesionales && (
        <label className="filtro-agenda">
          Agenda de
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="">Todos</option>
            {equipo.profesionales.map((profesional) => (
              <option key={profesional.id} value={profesional.id}>
                {profesional.nombre}
              </option>
            ))}
          </select>
        </label>
      )}

      {error && <p role="alert" className="error">{error}</p>}

      {sinServicios && (
        <p className="aviso">
          Para agendar turnos, primero{' '}
          {verServicios ? (
            <Link to={`/negocios/${negocioId}/servicios`}>registrá un servicio</Link>
          ) : (
            'el negocio tiene que registrar un servicio'
          )}
          .
        </p>
      )}

      {modo && servicios && equipo ? (
        <TurnoForm
          key={modo.tipo === 'editar' ? modo.turno.id : 'nuevo'}
          idToken={idToken}
          negocioId={negocioId}
          servicios={servicios}
          equipo={equipo}
          profesionalInicial={filtro}
          turno={modo.tipo === 'editar' ? modo.turno : undefined}
          fechaInicial={fecha}
          onSesionVencida={onSesionVencida}
          onCerrar={() => setModo(null)}
          onGuardado={(guardado) => {
            setModo(null)
            setFecha(guardado.fecha)
            // Que se vea el turno guardado, aunque quede en otra agenda.
            if (filtro && filtro !== guardado.profesional.id) setFiltro('')
            setVersion((v) => v + 1)
          }}
        />
      ) : (
        !sinServicios && (
          <button className="boton-principal" onClick={() => setModo({ tipo: 'nuevo' })}>
            Nuevo turno
          </button>
        )
      )}

      {turnos && turnos.length === 0 && <p>No hay turnos para este día.</p>}
      <ul className="lista">
        {turnos?.map((turno) => {
          const cancelado = turno.estado === 'CANCELADO'
          const cerrado = turno.resultado !== null
          return (
            <li key={turno.id} className={cancelado ? 'turno-cancelado' : undefined}>
              <span>
                <strong>
                  {turno.horaInicio}–{turno.horaFin}
                </strong>{' '}
                ·{' '}
                <NombreCliente
                  negocioId={negocioId}
                  cliente={turno.cliente}
                  enlace={verClientes}
                />{' '}
                · {turno.servicio.nombre}
                {turno.canal === 'WEB' && <span className="etiqueta"> · Reserva web</span>}
                {turno.canal === 'TELEGRAM' && (
                  <span className="etiqueta"> · Reserva por Telegram</span>
                )}
                {cancelado && <span className="etiqueta"> Cancelado</span>}
                {!equipo?.agendaPropia && (
                  <span className="detalle-turno">Atiende: {turno.profesional.nombre}</span>
                )}
                <span className="detalle-turno">Pago: {estadoDePago(turno)}</span>
                {avisoAlCliente(turno) && (
                  <span className="detalle-turno">Aviso al cliente: {avisoAlCliente(turno)}</span>
                )}
                {turno.nombreInformado && turno.nombreInformado !== turno.cliente.nombre && (
                  <span className="detalle-turno">Reservó como: {turno.nombreInformado}</span>
                )}
                {/* RF-30: la nota del cliente se muestra como texto, nunca como HTML (CP-S4-13). */}
                {turno.notaCliente && (
                  <span className="detalle-turno">Nota: {turno.notaCliente}</span>
                )}
              </span>
              <AccionesCierre
                idToken={idToken}
                negocioId={negocioId}
                turno={turno}
                onSesionVencida={onSesionVencida}
                onActualizado={(actualizado) =>
                  setTurnos((actuales) =>
                    (actuales ?? []).map((t) => (t.id === actualizado.id ? actualizado : t)),
                  )
                }
              />
              {/* Un turno cerrado ya es historial: no se edita ni se cancela. */}
              {!cancelado &&
                !cerrado &&
                (aCancelar === turno.id ? (
                  <span className="acciones">
                    ¿Cancelar este turno?
                    <button onClick={() => void cancelar(turno.id)}>Sí, cancelar</button>
                    <button onClick={() => setACancelar(null)}>No</button>
                  </span>
                ) : (
                  <span className="acciones">
                    <button onClick={() => setModo({ tipo: 'editar', turno })}>Editar</button>
                    <button onClick={() => setACancelar(turno.id)}>Cancelar</button>
                  </span>
                ))}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
