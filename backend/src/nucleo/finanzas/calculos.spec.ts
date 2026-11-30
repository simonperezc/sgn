import { PeriodoMeta, ResultadoTurno, TipoMovimiento } from '../entities/enums';
import {
  aCentesimos,
  deCentesimos,
  estadisticasDelPeriodo,
  progresoDeMeta,
  rangoDelPeriodo,
  totalesDelPeriodo,
  type TurnoCerrado,
} from './calculos';
import { validarMonto } from './finanzas.validacion';

const NOVIEMBRE = rangoDelPeriodo(PeriodoMeta.MENSUAL, '2026-11-15');

describe('Finanzas: montos, metas y períodos (CU 12)', () => {
  it('CP-S4-48: un ingreso de 1250,50 se guarda y se muestra exacto, sin redondeos', () => {
    expect(aCentesimos('1250.50')).toBe(125050);
    expect(deCentesimos(aCentesimos(1250.5))).toBe('1250.50');
    expect(
      totalesDelPeriodo(
        [
          {
            tipo: TipoMovimiento.INGRESO,
            monto: '1250.50',
            fecha: '2026-11-10',
          },
          { tipo: TipoMovimiento.INGRESO, monto: '0.10', fecha: '2026-11-11' },
          { tipo: TipoMovimiento.INGRESO, monto: '0.20', fecha: '2026-11-12' },
        ],
        NOVIEMBRE,
      ).ingresos,
    ).toBe('1250.80');
  });

  it('CP-S4-51: una meta con monto 0 y otra con monto negativo se rechazan', () => {
    expect(validarMonto(0)?.campo).toBe('monto');
    expect(validarMonto(-500)?.campo).toBe('monto');
    expect(validarMonto(100000)).toBeNull();
  });

  it('CP-S4-52: con meta mensual de 100000 e ingresos del mes por 25000, el progreso es del 25 %', () => {
    expect(progresoDeMeta('100000.00', '25000.00')).toEqual({
      porcentaje: 25,
      cumplida: false,
    });
  });

  it('CP-S4-53: con ingresos por 120000 sobre una meta de 100000, la meta se muestra cumplida, sin errores', () => {
    expect(progresoDeMeta('100000.00', '120000.00')).toEqual({
      porcentaje: 120,
      cumplida: true,
    });
  });

  it('CP-S4-54: un ingreso del último día del mes y otro del primero del mes siguiente se suman cada uno a su mes', () => {
    const movimientos = [
      { tipo: TipoMovimiento.INGRESO, monto: '1000.00', fecha: '2026-11-30' },
      { tipo: TipoMovimiento.INGRESO, monto: '2000.00', fecha: '2026-12-01' },
    ];
    expect(totalesDelPeriodo(movimientos, NOVIEMBRE).ingresos).toBe('1000.00');
    expect(
      totalesDelPeriodo(
        movimientos,
        rangoDelPeriodo(PeriodoMeta.MENSUAL, '2026-12-01'),
      ).ingresos,
    ).toBe('2000.00');
  });

  it('calcula ingresos, gastos y balance del período', () => {
    expect(
      totalesDelPeriodo(
        [
          {
            tipo: TipoMovimiento.INGRESO,
            monto: '5000.00',
            fecha: '2026-11-02',
          },
          { tipo: TipoMovimiento.GASTO, monto: '1200.75', fecha: '2026-11-03' },
        ],
        NOVIEMBRE,
      ),
    ).toEqual({ ingresos: '5000.00', gastos: '1200.75', balance: '3799.25' });
  });

  it('los períodos son la semana de lunes a domingo, el mes y el año calendario', () => {
    // 2026-11-29 es domingo; 2026-11-30, lunes.
    expect(rangoDelPeriodo(PeriodoMeta.SEMANAL, '2026-11-29')).toEqual({
      desde: '2026-11-23',
      hasta: '2026-11-29',
    });
    expect(rangoDelPeriodo(PeriodoMeta.SEMANAL, '2026-11-30')).toEqual({
      desde: '2026-11-30',
      hasta: '2026-12-06',
    });
    expect(rangoDelPeriodo(PeriodoMeta.MENSUAL, '2028-02-10')).toEqual({
      desde: '2028-02-01',
      hasta: '2028-02-29',
    });
    expect(rangoDelPeriodo(PeriodoMeta.ANUAL, '2026-06-15')).toEqual({
      desde: '2026-01-01',
      hasta: '2026-12-31',
    });
  });
});

function turno(
  clienteId: string,
  servicio: string,
  resultado: ResultadoTurno | null,
  fecha = '2026-11-10',
): TurnoCerrado {
  return { clienteId, servicio, resultado, fecha };
}

const { REALIZADO, NO_ASISTIO } = ResultadoTurno;

describe('Estadísticas del período (RF-49 a RF-51, RF-92)', () => {
  it('CP-S4-56: 3 turnos realizados de 3 clientes distintos son 3 clientes atendidos y 3 servicios realizados', () => {
    const estadisticas = estadisticasDelPeriodo(
      [
        turno('c1', 'Consulta', REALIZADO),
        turno('c2', 'Consulta', REALIZADO),
        turno('c3', 'Limpieza', REALIZADO),
      ],
      NOVIEMBRE,
    );
    expect(estadisticas.clientesAtendidos).toBe(3);
    expect(estadisticas.serviciosRealizados).toBe(3);
  });

  it('CP-S4-57: con 2 realizados, 1 "no asistió", 1 cancelado y 1 sin cerrar, solo se cuentan los 2 realizados', () => {
    // Los cancelados y los sin cerrar no tienen resultado.
    const estadisticas = estadisticasDelPeriodo(
      [
        turno('c1', 'Consulta', REALIZADO),
        turno('c2', 'Consulta', REALIZADO),
        turno('c3', 'Consulta', NO_ASISTIO),
        turno('c4', 'Consulta', null),
        turno('c5', 'Consulta', null),
      ],
      NOVIEMBRE,
    );
    expect(estadisticas.clientesAtendidos).toBe(2);
    expect(estadisticas.serviciosRealizados).toBe(2);
  });

  it('un mismo cliente atendido dos veces cuenta como un cliente y dos servicios', () => {
    const estadisticas = estadisticasDelPeriodo(
      [turno('c1', 'Consulta', REALIZADO), turno('c1', 'Limpieza', REALIZADO)],
      NOVIEMBRE,
    );
    expect(estadisticas.clientesAtendidos).toBe(1);
    expect(estadisticas.serviciosRealizados).toBe(2);
  });

  it('CP-S4-58: con 3 turnos realizados del servicio A y 1 del B, el más demandado es el A', () => {
    const estadisticas = estadisticasDelPeriodo(
      [
        turno('c1', 'A', REALIZADO),
        turno('c2', 'A', REALIZADO),
        turno('c3', 'A', REALIZADO),
        turno('c4', 'B', REALIZADO),
      ],
      NOVIEMBRE,
    );
    expect(estadisticas.masDemandados).toEqual([
      { servicio: 'A', cantidad: 3 },
    ]);
  });

  it('si hay empate en el servicio más demandado, se muestran todos', () => {
    const estadisticas = estadisticasDelPeriodo(
      [turno('c1', 'B', REALIZADO), turno('c2', 'A', REALIZADO)],
      NOVIEMBRE,
    );
    expect(estadisticas.masDemandados).toEqual([
      { servicio: 'A', cantidad: 1 },
      { servicio: 'B', cantidad: 1 },
    ]);
  });

  it('CP-S4-59: con 2 turnos "no asistió" y 3 realizados, se informan 2 inasistencias', () => {
    const estadisticas = estadisticasDelPeriodo(
      [
        turno('c1', 'A', NO_ASISTIO),
        turno('c2', 'A', NO_ASISTIO),
        turno('c3', 'A', REALIZADO),
        turno('c4', 'A', REALIZADO),
        turno('c5', 'A', REALIZADO),
      ],
      NOVIEMBRE,
    );
    expect(estadisticas.inasistencias).toBe(2);
  });

  it('CP-S4-60: de dos "no asistió" el último día del período y el día siguiente, solo cuenta el del período', () => {
    const estadisticas = estadisticasDelPeriodo(
      [
        turno('c1', 'A', NO_ASISTIO, '2026-11-30'),
        turno('c2', 'A', NO_ASISTIO, '2026-12-01'),
      ],
      NOVIEMBRE,
    );
    expect(estadisticas.inasistencias).toBe(1);
  });

  it('CP-S4-61: un período sin turnos cerrados muestra todos los indicadores en cero o sin datos, sin errores', () => {
    expect(estadisticasDelPeriodo([], NOVIEMBRE)).toEqual({
      clientesAtendidos: 0,
      serviciosRealizados: 0,
      masDemandados: [],
      inasistencias: 0,
    });
  });
});
