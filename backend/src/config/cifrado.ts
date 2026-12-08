import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ValueTransformer } from 'typeorm';

/**
 * Cifrado a nivel de aplicación de las notas (RNF-32): AES-256-GCM con la
 * clave de la variable CLAVE_CIFRADO (32 bytes en base64). El GCM además
 * detecta si el texto guardado fue alterado.
 *
 * Formato guardado: "v1:<iv>:<etiqueta>:<texto cifrado>" (base64). El prefijo
 * de versión permite cambiar la clave o el algoritmo más adelante.
 */
const VERSION = 'v1';
const ALGORITMO = 'aes-256-gcm';
const BYTES_IV = 12;

export const MENSAJE_CLAVE_INVALIDA =
  'La variable CLAVE_CIFRADO debe tener 32 bytes en base64 (por ejemplo, la salida de: openssl rand -base64 32)';

/** Devuelve la clave o falla si falta o no tiene 32 bytes. */
export function claveCifrado(valor: string | undefined): Buffer {
  const clave = Buffer.from(valor ?? '', 'base64');
  if (clave.length !== 32) {
    throw new Error(MENSAJE_CLAVE_INVALIDA);
  }
  return clave;
}

/** La clave configurada en la variable de entorno CLAVE_CIFRADO. */
export function claveDelEntorno(): Buffer {
  return claveCifrado(process.env.CLAVE_CIFRADO);
}

export function estaCifrado(valor: string): boolean {
  return valor.startsWith(`${VERSION}:`);
}

export function cifrar(texto: string, clave = claveDelEntorno()): string {
  const iv = randomBytes(BYTES_IV);
  const cifrador = createCipheriv(ALGORITMO, clave, iv);
  const datos = Buffer.concat([
    cifrador.update(texto, 'utf8'),
    cifrador.final(),
  ]);
  const etiqueta = cifrador.getAuthTag();
  return [VERSION, iv, etiqueta, datos]
    .map((parte) =>
      typeof parte === 'string' ? parte : parte.toString('base64'),
    )
    .join(':');
}

/**
 * Descifra un valor guardado. Un texto sin el prefijo se devuelve tal cual
 * (notas anteriores a la migración que las cifra). Un valor alterado o
 * cifrado con otra clave lanza un error.
 */
export function descifrar(valor: string, clave = claveDelEntorno()): string {
  if (!estaCifrado(valor)) {
    return valor;
  }
  const [, iv, etiqueta, datos] = valor.split(':');
  const descifrador = createDecipheriv(
    ALGORITMO,
    clave,
    Buffer.from(iv, 'base64'),
  );
  descifrador.setAuthTag(Buffer.from(etiqueta, 'base64'));
  return Buffer.concat([
    descifrador.update(Buffer.from(datos, 'base64')),
    descifrador.final(),
  ]).toString('utf8');
}

/** Transformador de TypeORM para las columnas de texto cifradas. */
export const textoCifrado: ValueTransformer = {
  // Solo se cifran textos: los operadores de búsqueda (IsNull, etc.) pasan igual.
  to: (valor: unknown) => (typeof valor === 'string' ? cifrar(valor) : valor),
  from: (valor: unknown) =>
    typeof valor === 'string' ? descifrar(valor) : valor,
};
