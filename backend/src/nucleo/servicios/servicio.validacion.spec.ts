import {
  precioAGuardar,
  validarDuracion,
  validarNombreServicio,
  validarPrecio,
} from './servicio.validacion';

describe('Validación de servicios (RF-19)', () => {
  it.each([[0], [-15]])('CP-S3-22: la duración %i se rechaza', (duracion) => {
    expect(validarDuracion(duracion)?.campo).toBe('duracionMin');
  });

  it.each([[null], [undefined], ['']])('exige la duración (%j)', (valor) => {
    expect(validarDuracion(valor)?.mensaje).toContain('Ingresá');
  });

  it('rechaza una duración no entera y acepta una válida', () => {
    expect(validarDuracion(1.5)?.campo).toBe('duracionMin');
    expect(validarDuracion(30)).toBeNull();
  });

  it('exige el nombre', () => {
    expect(validarNombreServicio('   ')?.campo).toBe('nombre');
    expect(validarNombreServicio('Consulta')).toBeNull();
  });

  it('el precio es opcional: vacío significa sin precio', () => {
    for (const vacio of [undefined, null, '']) {
      expect(validarPrecio(vacio)).toBeNull();
      expect(precioAGuardar(vacio)).toBeNull();
    }
  });

  it('acepta precios mayores a 0 con hasta 2 decimales', () => {
    for (const valido of [1500, 2800.5, 0.1, 99.99]) {
      expect(validarPrecio(valido)).toBeNull();
    }
    expect(precioAGuardar(2800.5)).toBe('2800.50');
  });

  it.each([[0], [-10], [12.345], ['1500'], [Number.NaN], [1e11]])(
    'rechaza el precio %p',
    (invalido) => {
      expect(validarPrecio(invalido)?.campo).toBe('precio');
    },
  );
});
