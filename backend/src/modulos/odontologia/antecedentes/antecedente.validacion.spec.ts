import { TipoAntecedente } from '../entities/enums';
import {
  validarDescripcion,
  validarTipo,
  validarVigente,
} from './antecedente.validacion';

describe('Validación de antecedentes clínicos', () => {
  it('acepta solo los tipos definidos', () => {
    expect(validarTipo(TipoAntecedente.ALERGIA)).toBeNull();
    for (const invalido of [undefined, null, '', 'OTRO', 1]) {
      expect(validarTipo(invalido)?.campo).toBe('tipo');
    }
  });

  it('exige una descripción de hasta 1000 caracteres', () => {
    expect(validarDescripcion('a'.repeat(1000))).toBeNull();
    for (const invalida of [undefined, null, '', '   ', 5, 'a'.repeat(1001)]) {
      expect(validarDescripcion(invalida)?.campo).toBe('descripcion');
    }
  });

  it('la vigencia es verdadero o falso', () => {
    expect(validarVigente(false)).toBeNull();
    expect(validarVigente('false')?.campo).toBe('vigente');
  });
});
