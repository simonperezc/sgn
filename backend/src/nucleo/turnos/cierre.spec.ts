import { validarNotaCierre, validarResultado } from './cierre.service';

describe('Cierre de turnos (CU 22, RF-86, RF-87)', () => {
  it.each([['REALIZADO'], ['NO_ASISTIO']])(
    'acepta el resultado %s',
    (resultado) => {
      expect(validarResultado(resultado)).toBeNull();
    },
  );

  it.each([['CANCELADO'], ['realizado'], [''], [null], [undefined], [1]])(
    'CP-S4-66: rechaza el cierre con un resultado distinto de "realizado" o "no asistió" (%p)',
    (resultado) => {
      expect(validarResultado(resultado)?.campo).toBe('resultado');
    },
  );

  it('la nota de cierre es opcional y tiene un largo máximo', () => {
    expect(validarNotaCierre(undefined)).toBeNull();
    expect(validarNotaCierre(null)).toBeNull();
    expect(validarNotaCierre('Se realizó la limpieza')).toBeNull();
    expect(validarNotaCierre('x'.repeat(1001))?.campo).toBe('nota');
    expect(validarNotaCierre(42)?.campo).toBe('nota');
  });
});
