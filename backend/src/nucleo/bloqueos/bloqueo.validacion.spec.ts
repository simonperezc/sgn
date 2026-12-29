import {
  validarDescripcion,
  validarFranjaAusencia,
  validarPeriodo,
} from './bloqueo.validacion';

const HOY = '2027-01-05';

describe('Validación de cierres y ausencias (CU 25)', () => {
  it('acepta períodos vigentes, aunque ya hayan empezado', () => {
    expect(validarPeriodo('2027-01-05', '2027-01-05', HOY)).toBeNull();
    expect(validarPeriodo('2027-01-01', '2027-01-10', HOY)).toBeNull();
  });

  it('rechaza períodos incompletos, invertidos, pasados o de más de un año', () => {
    expect(validarPeriodo('', '2027-01-10', HOY)?.campo).toBe('desde');
    expect(validarPeriodo('2027-01-10', undefined, HOY)?.campo).toBe('hasta');
    expect(validarPeriodo('2027-01-10', '2027-01-09', HOY)?.mensaje).toContain(
      'anterior',
    );
    expect(validarPeriodo('2027-01-01', '2027-01-04', HOY)?.mensaje).toContain(
      'ya pasó',
    );
    expect(validarPeriodo('2027-01-05', '2028-02-05', HOY)?.mensaje).toContain(
      'un año',
    );
  });

  it('una ausencia por horas es de un solo día y con las dos horas en orden', () => {
    const franja = (inicio: unknown, fin: unknown, hasta = HOY) =>
      validarFranjaAusencia(HOY, hasta, inicio, fin)?.mensaje;
    expect(franja(null, undefined)).toBeUndefined();
    expect(franja('14:00', '16:00')).toBeUndefined();
    expect(franja('14:00', null)).toContain('las dos horas');
    expect(franja('16:00', '14:00')).toContain('posterior');
    expect(franja('14:00', '16:00', '2027-01-06')).toContain('un solo día');
  });

  it('la descripción es opcional y corta', () => {
    expect(validarDescripcion(undefined)).toBeNull();
    expect(validarDescripcion('Vacaciones')).toBeNull();
    expect(validarDescripcion('a'.repeat(101))?.campo).toBe('descripcion');
  });
});
