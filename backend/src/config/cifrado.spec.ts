import { randomBytes } from 'node:crypto';
import {
  cifrar,
  claveCifrado,
  descifrar,
  MENSAJE_CLAVE_INVALIDA,
  textoCifrado,
} from './cifrado';

describe('Cifrado de notas (RNF-32)', () => {
  const clave = randomBytes(32);

  beforeAll(() => {
    process.env.CLAVE_CIFRADO = clave.toString('base64');
  });

  it('cifra y descifra un texto con tildes y emojis', () => {
    const texto = 'Paciente con sensibilidad, volver en 6 meses ✅';

    const cifrado = cifrar(texto, clave);

    expect(cifrado).toMatch(/^v1:/);
    expect(cifrado).not.toContain('sensibilidad');
    expect(descifrar(cifrado, clave)).toBe(texto);
  });

  it('el mismo texto se cifra distinto cada vez (vector de inicialización aleatorio)', () => {
    expect(cifrar('Nota', clave)).not.toBe(cifrar('Nota', clave));
  });

  it('detecta un valor alterado en la base', () => {
    const partes = cifrar('Nota original', clave).split(':');
    const datos = Buffer.from(partes[3], 'base64');
    datos[0] ^= 1;
    partes[3] = datos.toString('base64');

    expect(() => descifrar(partes.join(':'), clave)).toThrow();
  });

  it('no descifra con otra clave', () => {
    const cifrado = cifrar('Nota', clave);

    expect(() => descifrar(cifrado, randomBytes(32))).toThrow();
  });

  it('devuelve tal cual un texto guardado antes del cifrado (sin prefijo)', () => {
    expect(descifrar('Nota vieja', clave)).toBe('Nota vieja');
  });

  it('exige una clave de 32 bytes en base64', () => {
    expect(() => claveCifrado(undefined)).toThrow(MENSAJE_CLAVE_INVALIDA);
    expect(() => claveCifrado('')).toThrow(MENSAJE_CLAVE_INVALIDA);
    expect(() => claveCifrado(randomBytes(16).toString('base64'))).toThrow(
      MENSAJE_CLAVE_INVALIDA,
    );
    expect(claveCifrado(clave.toString('base64'))).toEqual(clave);
  });

  it('el transformador cifra textos y deja pasar nulos y operadores de búsqueda', () => {
    const operador = { tipo: 'IsNull' };

    const guardado = textoCifrado.to('Nota') as string;

    expect(guardado).toMatch(/^v1:/);
    expect(textoCifrado.from(guardado)).toBe('Nota');
    expect(textoCifrado.to(null)).toBeNull();
    expect(textoCifrado.from(null)).toBeNull();
    expect(textoCifrado.to(operador)).toBe(operador);
  });
});
