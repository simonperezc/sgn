import { EstadoPresupuesto } from '../entities/enums';
import {
  saldoDelTratamiento,
  saldoPendiente,
  validarMontoTotal,
  validarPago,
} from './saldo';

const pagos = (...montos: string[]) =>
  montos.map((monto) => ({ monto, anuladoEn: null }));

describe('Presupuestos (RF-61)', () => {
  it('CP-S6-28: rechaza un costo total de 0, negativo o no numérico', () => {
    for (const invalido of [0, -100, 'mil', null, NaN, 10.005]) {
      expect(validarMontoTotal(invalido)?.campo).toBe('montoTotal');
    }
  });

  it('CP-S6-29: acepta 8500,75 y su saldo es exacto', () => {
    expect(validarMontoTotal(8500.75)).toBeNull();
    expect(saldoPendiente('8500.75', [])).toBe(850075);
  });
});

describe('Pagos parciales y saldo (RF-63)', () => {
  it('CP-S6-38: 10000 con pagos de 3000 y 2000 deja un saldo de 5000', () => {
    expect(saldoPendiente('10000.00', pagos('3000.00', '2000.00'))).toBe(
      500000,
    );
  });

  it('CP-S6-40: con saldo 5000 acepta un pago de 5000 y queda en 0', () => {
    expect(validarPago(5000, 500000)).toBeNull();
    expect(saldoPendiente('5000.00', pagos('5000.00'))).toBe(0);
  });

  it('CP-S6-41: con saldo 5000 rechaza un pago de 5000,01', () => {
    expect(validarPago(5000.01, 500000)?.mensaje).toBe(
      'El pago supera el saldo pendiente',
    );
  });

  it('CP-S6-42: sin saldo rechaza cualquier pago', () => {
    for (const monto of [0.01, 100]) {
      expect(validarPago(monto, 0)?.mensaje).toBe(
        'El presupuesto no tiene saldo pendiente',
      );
    }
  });

  it('CP-S6-43: rechaza pagos de 0, negativos y no numéricos', () => {
    for (const invalido of [0, -1, 'cien', undefined]) {
      expect(validarPago(invalido, 500000)?.campo).toBe('monto');
    }
  });

  it('CP-S6-44: 0,30 con pagos de 0,10 y 0,20 queda exactamente en 0', () => {
    const saldo = saldoPendiente('0.30', pagos('0.10'));
    expect(validarPago(0.2, saldo)).toBeNull();
    expect(saldoPendiente('0.30', pagos('0.10', '0.20'))).toBe(0);
  });

  it('un pago anulado no descuenta del saldo', () => {
    const anulado = { monto: '3000.00', anuladoEn: new Date() };
    expect(saldoPendiente('10000.00', [anulado])).toBe(1000000);
  });

  it('sin presupuesto, o rechazado, el tratamiento no debe nada', () => {
    const presupuesto = (estado: EstadoPresupuesto) => ({
      estado,
      montoTotal: '100.00',
      pagos: [],
    });
    expect(saldoDelTratamiento(null)).toBe(0);
    expect(saldoDelTratamiento(presupuesto(EstadoPresupuesto.RECHAZADO))).toBe(
      0,
    );
    expect(saldoDelTratamiento(presupuesto(EstadoPresupuesto.PENDIENTE))).toBe(
      10000,
    );
  });
});
