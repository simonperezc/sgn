import { PeriodoMeta, ResultadoTurno, TipoMovimiento } from '../entities/enums';

/** Rango de fechas inclusivo ("AAAA-MM-DD"). */
export interface Rango {
  desde: string;
  hasta: string;
}

function aFecha(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Período que contiene una fecha: semana de lunes a domingo, mes o año
 * calendario (CP-S4-54, CP-S4-60). Sin zona horaria: trabaja sobre la fecha.
 */
export function rangoDelPeriodo(periodo: PeriodoMeta, fecha: string): Rango {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  if (periodo === PeriodoMeta.ANUAL) {
    return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` };
  }
  if (periodo === PeriodoMeta.MENSUAL) {
    const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    const mm = String(mes).padStart(2, '0');
    return {
      desde: `${anio}-${mm}-01`,
      hasta: `${anio}-${mm}-${String(ultimo).padStart(2, '0')}`,
    };
  }
  const base = new Date(Date.UTC(anio, mes - 1, dia));
  const desdeLunes = (base.getUTCDay() + 6) % 7; // lunes = 0
  const lunes = new Date(base);
  lunes.setUTCDate(base.getUTCDate() - desdeLunes);
  const domingo = new Date(lunes);
  domingo.setUTCDate(lunes.getUTCDate() + 6);
  return { desde: aFecha(lunes), hasta: aFecha(domingo) };
}

export function enRango(fecha: string, rango: Rango): boolean {
  return fecha >= rango.desde && fecha <= rango.hasta;
}

/**
 * Los montos se suman en centésimos enteros para no perder precisión con
 * decimales (CP-S4-48: 1250,50 se guarda y se muestra exacto).
 */
export function aCentesimos(monto: string | number): number {
  return Math.round(Number(monto) * 100);
}

export function deCentesimos(centesimos: number): string {
  const signo = centesimos < 0 ? '-' : '';
  const absoluto = Math.abs(centesimos);
  return `${signo}${Math.floor(absoluto / 100)}.${String(absoluto % 100).padStart(2, '0')}`;
}

export interface Totales {
  ingresos: string;
  gastos: string;
  balance: string;
}

/** Ingresos, gastos y balance de los movimientos que caen en el rango (CP-S4-43, 44, 54). */
export function totalesDelPeriodo(
  movimientos: { tipo: TipoMovimiento; monto: string; fecha: string }[],
  rango: Rango,
): Totales {
  let ingresos = 0;
  let gastos = 0;
  for (const movimiento of movimientos) {
    if (!enRango(movimiento.fecha, rango)) continue;
    if (movimiento.tipo === TipoMovimiento.INGRESO)
      ingresos += aCentesimos(movimiento.monto);
    else gastos += aCentesimos(movimiento.monto);
  }
  return {
    ingresos: deCentesimos(ingresos),
    gastos: deCentesimos(gastos),
    balance: deCentesimos(ingresos - gastos),
  };
}

/**
 * Progreso de la meta en porcentaje, con un decimal (RF-48). Puede superar el
 * 100 % (CP-S4-53): la meta se informa cumplida.
 */
export function progresoDeMeta(
  meta: string,
  ingresos: string,
): { porcentaje: number; cumplida: boolean } {
  const objetivo = aCentesimos(meta);
  const logrado = aCentesimos(ingresos);
  const porcentaje =
    objetivo > 0 ? Math.round((logrado / objetivo) * 1000) / 10 : 0;
  return { porcentaje, cumplida: logrado >= objetivo };
}

export interface TurnoCerrado {
  clienteId: string;
  servicio: string;
  resultado: ResultadoTurno | null;
  fecha: string;
}

export interface Estadisticas {
  /** RF-49: clientes distintos con al menos un turno realizado. */
  clientesAtendidos: number;
  /** RF-50: turnos realizados. */
  serviciosRealizados: number;
  /** RF-51: los servicios con más turnos realizados (todos, si hay empate). */
  masDemandados: { servicio: string; cantidad: number }[];
  /** RF-92: turnos cerrados como "no asistió". */
  inasistencias: number;
}

/**
 * Estadísticas del período por fecha del turno (RF-49 a RF-51, RF-92). Solo
 * cuentan los turnos cerrados: los cancelados o sin cerrar no (CP-S4-57).
 */
export function estadisticasDelPeriodo(
  turnos: TurnoCerrado[],
  rango: Rango,
): Estadisticas {
  const delPeriodo = turnos.filter((turno) => enRango(turno.fecha, rango));
  const realizados = delPeriodo.filter(
    (turno) => turno.resultado === ResultadoTurno.REALIZADO,
  );
  const porServicio = new Map<string, number>();
  for (const turno of realizados) {
    porServicio.set(turno.servicio, (porServicio.get(turno.servicio) ?? 0) + 1);
  }
  const maximo = Math.max(0, ...porServicio.values());
  return {
    clientesAtendidos: new Set(realizados.map((turno) => turno.clienteId)).size,
    serviciosRealizados: realizados.length,
    masDemandados:
      maximo === 0
        ? []
        : [...porServicio.entries()]
            .filter(([, cantidad]) => cantidad === maximo)
            .map(([servicio, cantidad]) => ({ servicio, cantidad }))
            .sort((a, b) => a.servicio.localeCompare(b.servicio)),
    inasistencias: delPeriodo.filter(
      (turno) => turno.resultado === ResultadoTurno.NO_ASISTIO,
    ).length,
  };
}
