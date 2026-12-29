import {
  nombreVisibleInicial,
  validarNombreVisible,
  validarServicioIds,
  validarSiNo,
} from './profesional.validacion';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('Validación de profesionales (CU 24)', () => {
  it('exige un nombre visible de hasta 100 caracteres', () => {
    expect(validarNombreVisible('Dra. Pérez')).toBeNull();
    expect(validarNombreVisible('a'.repeat(100))).toBeNull();
    expect(validarNombreVisible('   ')?.campo).toBe('nombreVisible');
    expect(validarNombreVisible(undefined)?.campo).toBe('nombreVisible');
    expect(validarNombreVisible('a'.repeat(101))?.mensaje).toContain('100');
  });

  it('recorta el nombre de la cuenta al largo permitido', () => {
    expect(nombreVisibleInicial('  Eva  ')).toBe('Eva');
    expect(nombreVisibleInicial('a'.repeat(150))).toHaveLength(100);
  });

  it('exige al menos un servicio, con ids válidos', () => {
    expect(validarServicioIds([ID])).toBeNull();
    expect(validarServicioIds([])?.campo).toBe('servicioIds');
    expect(validarServicioIds(['x'])?.campo).toBe('servicioIds');
    expect(validarServicioIds(undefined)?.campo).toBe('servicioIds');
  });

  it('solo acepta verdadero o falso', () => {
    expect(validarSiNo('atiende', false)).toBeNull();
    expect(validarSiNo('atiende', 'no')?.campo).toBe('atiende');
  });
});
