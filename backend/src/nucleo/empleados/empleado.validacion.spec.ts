import {
  normalizarCorreo,
  validarCorreo,
  validarPaneles,
} from './empleado.validacion';
import { panelesAsignables, panelesDeEmpleado } from '../negocios/paneles';
import { Plantilla } from '../entities/enums';

describe('Validación de empleados (CU 13)', () => {
  it('CP-S5-04: el correo se compara sin mayúsculas ni espacios', () => {
    expect(normalizarCorreo('  Ana@Correo.com ')).toBe('ana@correo.com');
  });

  it('CP-S5-03: rechaza textos que no son un correo', () => {
    for (const valor of [
      'ana',
      'ana@',
      'ana correo.com',
      'a b@c.com',
      3,
      null,
    ]) {
      expect(validarCorreo(valor)).toMatchObject({ campo: 'correo' });
    }
    expect(validarCorreo('ana@correo.com')).toBeNull();
  });

  it('solo acepta paneles asignables de la plantilla', () => {
    const asignables = panelesAsignables(Plantilla.GENERICO);

    expect(asignables).toEqual(['servicios', 'agenda', 'clientes', 'finanzas']);
    expect(validarPaneles(['agenda', 'clientes'], asignables)).toBeNull();
    expect(validarPaneles([], asignables)).toBeNull();
    expect(validarPaneles(['empleados'], asignables)).not.toBeNull();
    expect(validarPaneles(['tratamientos'], asignables)).not.toBeNull();
    expect(validarPaneles('agenda', asignables)).not.toBeNull();
  });
});

describe('Paneles de un empleado (RF-54, RF-55)', () => {
  it('sin paneles individuales usa los por defecto; con individuales, solo esos', () => {
    expect(
      panelesDeEmpleado(Plantilla.GENERICO, null, ['clientes', 'agenda']),
    ).toEqual(['agenda', 'clientes']);
    expect(
      panelesDeEmpleado(Plantilla.GENERICO, ['finanzas'], ['agenda']),
    ).toEqual(['finanzas']);
  });

  it('nunca incluye paneles que no se asignan o que la plantilla no tiene', () => {
    expect(
      panelesDeEmpleado(
        Plantilla.GENERICO,
        ['empleados', 'tratamientos', 'agenda'],
        [],
      ),
    ).toEqual(['agenda']);
  });
});
