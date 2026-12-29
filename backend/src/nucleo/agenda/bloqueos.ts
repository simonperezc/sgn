import {
  LessThanOrEqual,
  MoreThanOrEqual,
  type EntityManager,
  type FindOperator,
} from 'typeorm';
import { AusenciaProfesional } from '../entities/ausencia-profesional.entity';
import { CierreNegocio } from '../entities/cierre-negocio.entity';
import type { Turno } from '../entities/turno.entity';
import type { Franja, HorarioDisponible } from '../negocios/negocio.validacion';
import {
  aHora,
  aMinutos,
  diaDeLaSemana,
  Rango,
  seSuperponen,
} from './disponibilidad';

type Periodo = Pick<CierreNegocio, 'desde' | 'hasta'>;
type Ausencia = Pick<
  AusenciaProfesional,
  'profesionalId' | 'desde' | 'hasta' | 'horaInicio' | 'horaFin'
>;

/** Cierres y ausencias que pueden afectar a un período (RF-106). */
export interface Bloqueados {
  cierres: Periodo[];
  ausencias: Ausencia[];
}

const DIA_COMPLETO: Rango = { inicio: 0, fin: 24 * 60 };

/** Los que se cruzan con las fechas dadas; sin `hasta`, de ahí en adelante. */
export async function bloqueosEntre(
  em: EntityManager,
  negocioId: string,
  desde: string,
  hasta?: string,
): Promise<Bloqueados> {
  const cruza: { hasta: FindOperator<string>; desde?: FindOperator<string> } = {
    hasta: MoreThanOrEqual(desde),
    ...(hasta === undefined ? {} : { desde: LessThanOrEqual(hasta) }),
  };
  const [cierres, ausencias] = await Promise.all([
    em.findBy(CierreNegocio, { negocioId, ...cruza }),
    em.findBy(AusenciaProfesional, { profesional: { negocioId }, ...cruza }),
  ]);
  return { cierres, ausencias };
}

function incluye(periodo: Periodo, fecha: string): boolean {
  return periodo.desde <= fecha && fecha <= periodo.hasta;
}

export function estaCerrado(bloqueos: Bloqueados, fecha: string): boolean {
  return bloqueos.cierres.some((cierre) => incluye(cierre, fecha));
}

/** Rangos del día en que un profesional está ausente. */
export function ausenciasDelDia(
  bloqueos: Bloqueados,
  profesionalId: string,
  fecha: string,
): Rango[] {
  return bloqueos.ausencias
    .filter((a) => a.profesionalId === profesionalId && incluye(a, fecha))
    .map((a) =>
      a.horaInicio && a.horaFin
        ? { inicio: aMinutos(a.horaInicio), fin: aMinutos(a.horaFin) }
        : DIA_COMPLETO,
    );
}

/** Lo que queda de las franjas al sacarles un rango. */
function restar(franjas: Franja[], rango: Rango): Franja[] {
  return franjas.flatMap((franja) => {
    const inicio = aMinutos(franja.inicio);
    const fin = aMinutos(franja.fin);
    const partes = [
      { inicio, fin: Math.min(fin, rango.inicio) },
      { inicio: Math.max(inicio, rango.fin), fin },
    ];
    // Una franja que no se cruza con el rango queda como está.
    return seSuperponen({ inicio, fin }, rango)
      ? partes
          .filter((parte) => parte.inicio < parte.fin)
          .map((parte) => ({
            inicio: aHora(parte.inicio),
            fin: aHora(parte.fin),
          }))
      : [franja];
  });
}

/** Horario de un día sin los cierres ni las ausencias, que siempre ganan. */
export function sinBloqueos(
  horario: HorarioDisponible,
  bloqueos: Bloqueados,
  profesionalId: string,
  fecha: string,
): HorarioDisponible {
  const dia = diaDeLaSemana(fecha);
  if (estaCerrado(bloqueos, fecha)) {
    return { [dia]: [] };
  }
  const franjas = ausenciasDelDia(bloqueos, profesionalId, fecha).reduce(
    restar,
    horario[dia] ?? [],
  );
  return { [dia]: franjas };
}

/** Por qué un turno ya agendado quedó afectado, o nulo si no lo está. */
export function bloqueoDelTurno(
  bloqueos: Bloqueados,
  turno: Pick<Turno, 'fecha' | 'horaInicio' | 'horaFin' | 'profesionalId'>,
): 'CIERRE' | 'AUSENCIA' | null {
  if (estaCerrado(bloqueos, turno.fecha)) {
    return 'CIERRE';
  }
  const rango = {
    inicio: aMinutos(turno.horaInicio),
    fin: aMinutos(turno.horaFin),
  };
  return ausenciasDelDia(bloqueos, turno.profesionalId, turno.fecha).some(
    (ausencia) => seSuperponen(rango, ausencia),
  )
    ? 'AUSENCIA'
    : null;
}
