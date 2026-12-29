import type { EntityManager } from 'typeorm';
import { TipoHorario } from '../entities/enums';
import type { Negocio } from '../entities/negocio.entity';
import { Profesional } from '../entities/profesional.entity';
import { Servicio } from '../entities/servicio.entity';
import { Turno } from '../entities/turno.entity';
import type { Franja, HorarioDisponible } from '../negocios/negocio.validacion';
import {
  motivoNoDisponible,
  Ocupado,
  sugerirHorarios,
} from '../turnos/turno.validacion';
import {
  ausenciasDelDia,
  bloqueosEntre,
  estaCerrado,
  sinBloqueos,
} from './bloqueos';
import {
  aHora,
  aMinutos,
  diaDeLaSemana,
  Rango,
  seSuperponen,
} from './disponibilidad';
import { horariosLibres } from './horarios-libres';
import { turnosQueOcupan } from './vigencia';

/** Lo que rige un día: el horario de un profesional y los turnos que ya tiene. */
export interface AgendaProfesional {
  profesional: Profesional;
  horario: HorarioDisponible;
  ocupados: Ocupado[];
  /** Ya descontados del horario; sirven para explicar por qué no hay lugar. */
  cerrado?: boolean;
  ausencias?: Rango[];
}

export type MotivoSinLugar =
  'OCUPADO' | 'FUERA_DE_HORARIO' | 'SIN_PROFESIONAL' | 'CERRADO' | 'AUSENTE';

type ConHorario = Pick<Servicio, 'tipoHorario' | 'horario'>;

/** Partes en común de dos listas de franjas. */
function coincidencia(a: Franja[], b: Franja[]): Franja[] {
  return a.flatMap((una) =>
    b.flatMap((otra) => {
      const inicio = Math.max(aMinutos(una.inicio), aMinutos(otra.inicio));
      const fin = Math.min(aMinutos(una.fin), aMinutos(otra.fin));
      return inicio < fin ? [{ inicio: aHora(inicio), fin: aHora(fin) }] : [];
    }),
  );
}

/**
 * Horario que rige una fecha para un servicio con un profesional (RF-103): el
 * propio del servicio reemplaza al del negocio y, si el profesional tiene uno,
 * vale solo lo que coincide. Devuelve únicamente el día de esa fecha.
 */
export function horarioDelDia(
  negocio: Pick<Negocio, 'horarioDisponible'>,
  servicio: ConHorario,
  profesional: Pick<Profesional, 'horario'>,
  fecha: string,
): HorarioDisponible {
  const dia = diaDeLaSemana(fecha);
  const delNegocio = (negocio.horarioDisponible ?? {}) as HorarioDisponible;
  let franjas: Franja[];
  if (servicio.tipoHorario === TipoHorario.FECHAS) {
    franjas = servicio.horario?.[fecha] ?? [];
  } else if (servicio.tipoHorario === TipoHorario.SEMANAL) {
    franjas = servicio.horario?.[dia] ?? [];
  } else {
    franjas = delNegocio[dia] ?? [];
  }
  if (profesional.horario) {
    franjas = coincidencia(franjas, profesional.horario[dia] ?? []);
  }
  return { [dia]: franjas };
}

/** Hay al menos una franja de atención ese día. */
export function atiendeEseDia(horario: HorarioDisponible): boolean {
  return Object.values(horario).some((franjas) => franjas.length > 0);
}

/**
 * Traba el registro del profesional hasta el fin de la transacción y confirma
 * que sigue atendiendo: una baja simultánea espera, o ya se ve acá (RF-107).
 */
export async function sigueAtendiendo(
  em: EntityManager,
  profesionalId: string,
): Promise<boolean> {
  const profesional = await em.findOne(Profesional, {
    where: { id: profesionalId, atiende: true },
    lock: { mode: 'pessimistic_read' },
  });
  return profesional !== null;
}

/** Filtro de turnos por profesional; sin id, los de todos (RF-105). */
export function enLaAgendaDe(profesionalId?: string): {
  profesionalId?: string;
} {
  return profesionalId === undefined ? {} : { profesionalId };
}

/** Primero el dueño y después por orden de incorporación. */
export function porIncorporacion(
  negocio: Pick<Negocio, 'propietarioId'>,
  profesionales: Profesional[],
): Profesional[] {
  const esDueno = (p: Profesional) => p.usuarioId === negocio.propietarioId;
  return [...profesionales].sort(
    (a, b) =>
      Number(esDueno(b)) - Number(esDueno(a)) ||
      a.creadoEn.getTime() - b.creadoEn.getTime() ||
      a.id.localeCompare(b.id),
  );
}

export function realiza(profesional: Profesional, servicioId: string): boolean {
  return (
    profesional.todosLosServicios ||
    profesional.servicios.some((servicio) => servicio.id === servicioId)
  );
}

/** Quienes atienden turnos y realizan el servicio (RF-101). */
export async function profesionalesDelServicio(
  em: EntityManager,
  negocio: Negocio,
  servicioId: string,
): Promise<Profesional[]> {
  return (await quienesAtienden(em, negocio)).filter((profesional) =>
    realiza(profesional, servicioId),
  );
}

/** Todos los que atienden turnos, por orden de incorporación. */
export async function quienesAtienden(
  em: EntityManager,
  negocio: Negocio,
): Promise<Profesional[]> {
  const profesionales = await em.find(Profesional, {
    where: { negocioId: negocio.id, atiende: true },
    relations: { servicios: true },
  });
  return porIncorporacion(negocio, profesionales);
}

/**
 * Nombre visible para los mensajes al cliente, solo si en el negocio atiende
 * más de una persona; si no, nulo.
 */
export async function nombreSiHayVarios(
  em: EntityManager,
  negocioId: string,
  profesional: Pick<Profesional, 'nombreVisible'>,
): Promise<string | null> {
  const cantidad = await em.countBy(Profesional, { negocioId, atiende: true });
  return cantidad > 1 ? profesional.nombreVisible : null;
}

/** " con Dra. Pérez", o vacío si no hace falta nombrar a nadie. */
export function conProfesional(nombre: string | null): string {
  return nombre ? ` con ${nombre}` : '';
}

/**
 * Servicios que se ofrecen a los clientes: los activos que realiza al menos un
 * profesional (CP-S6-72).
 */
export async function serviciosOfrecidos(
  em: EntityManager,
  negocioId: string,
): Promise<Servicio[]> {
  const [servicios, profesionales] = await Promise.all([
    em.find(Servicio, {
      where: { negocioId, activo: true },
      order: { nombre: 'ASC' },
    }),
    em.find(Profesional, {
      where: { negocioId, atiende: true },
      relations: { servicios: true },
    }),
  ]);
  return servicios.filter((servicio) =>
    profesionales.some((profesional) => realiza(profesional, servicio.id)),
  );
}

/** Agenda de cada profesional en una fecha, con una sola lectura de turnos. */
export async function agendasDelDia(
  em: EntityManager,
  negocio: Negocio,
  servicio: Servicio,
  profesionales: Profesional[],
  fecha: string,
): Promise<AgendaProfesional[]> {
  if (profesionales.length === 0) {
    return [];
  }
  const turnos = await em.findBy(
    Turno,
    turnosQueOcupan({ negocioId: negocio.id, fecha }),
  );
  const bloqueos = await bloqueosEntre(em, negocio.id, fecha, fecha);
  return profesionales.map((profesional) => ({
    profesional,
    horario: sinBloqueos(
      horarioDelDia(negocio, servicio, profesional, fecha),
      bloqueos,
      profesional.id,
      fecha,
    ),
    cerrado: estaCerrado(bloqueos, fecha),
    ausencias: ausenciasDelDia(bloqueos, profesional.id, fecha),
    ocupados: turnos
      .filter((turno) => turno.profesionalId === profesional.id)
      .map((turno) => ({
        id: turno.id,
        inicio: aMinutos(turno.horaInicio),
        fin: aMinutos(turno.horaFin),
      })),
  }));
}

/**
 * Asigna el turno: entre los que están libres, al que tiene menos turnos ese
 * día; si empatan, al que se incorporó primero (RF-104). Si no hay lugar,
 * devuelve el motivo. Se llama con la agenda del día bloqueada.
 */
export function asignarProfesional(
  agendas: AgendaProfesional[],
  fecha: string,
  rango: Rango,
  excluirId?: string,
): { profesional: Profesional } | { motivo: MotivoSinLugar } {
  if (agendas.length === 0) {
    return { motivo: 'SIN_PROFESIONAL' };
  }
  const motivos = agendas.map(({ horario, ocupados }) =>
    motivoNoDisponible(horario, fecha, rango, ocupados, excluirId),
  );
  const libres = agendas.filter((_, i) => motivos[i] === null);
  if (libres.length === 0) {
    if (motivos.includes('OCUPADO')) {
      return { motivo: 'OCUPADO' };
    }
    if (agendas.some((agenda) => agenda.cerrado)) {
      return { motivo: 'CERRADO' };
    }
    const ausente = agendas.some((agenda) =>
      agenda.ausencias?.some((ausencia) => seSuperponen(rango, ausencia)),
    );
    return { motivo: ausente ? 'AUSENTE' : 'FUERA_DE_HORARIO' };
  }
  const elegida = libres.reduce((mejor, agenda) =>
    agenda.ocupados.length < mejor.ocupados.length ? agenda : mejor,
  );
  return { profesional: elegida.profesional };
}

/** Horarios en los que hay al menos un profesional libre (RF-102). */
export function horariosConLugar(
  agendas: AgendaProfesional[],
  fecha: string,
  duracionMin: number,
  desde = 0,
): string[] {
  const horas = agendas.flatMap(({ horario, ocupados }) =>
    horariosLibres(horario, fecha, duracionMin, ocupados, desde),
  );
  return [...new Set(horas)].sort();
}

/** Los horarios libres más cercanos al pedido, entre todas las agendas. */
export function sugerirEntreAgendas(
  agendas: AgendaProfesional[],
  fecha: string,
  duracionMin: number,
  deseado: number,
  opciones: { excluirId?: string; desde?: number } = {},
  cantidad = 3,
): string[] {
  const horas = agendas.flatMap(({ horario, ocupados }) =>
    sugerirHorarios(horario, fecha, duracionMin, ocupados, deseado, {
      ...opciones,
      cantidad,
    }),
  );
  const distancia = (hora: string) => Math.abs(aMinutos(hora) - deseado);
  return [...new Set(horas)]
    .sort((a, b) => distancia(a) - distancia(b) || a.localeCompare(b))
    .slice(0, cantidad)
    .sort();
}
