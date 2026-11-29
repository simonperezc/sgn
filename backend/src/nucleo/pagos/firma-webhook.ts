import { createHmac, timingSafeEqual } from 'node:crypto';

export interface DatosFirma {
  /** Encabezado x-signature: "ts=...,v1=...". */
  firma: string | undefined;
  /** Encabezado x-request-id. */
  idPedido: string | undefined;
  /** Parámetro data.id de la URL de la notificación. */
  idDato: string | undefined;
  secreto: string;
}

/**
 * Valida que una notificación venga de Mercado Pago (CP-S4-36): HMAC-SHA256
 * con la clave secreta sobre "id:<data.id>;request-id:<x-request-id>;ts:<ts>;".
 * Si data.id es alfanumérico va en minúsculas; las partes que faltan se omiten.
 */
export function firmaValida({
  firma,
  idPedido,
  idDato,
  secreto,
}: DatosFirma): boolean {
  if (!firma || !secreto) {
    return false;
  }
  const partes = Object.fromEntries(
    firma.split(',').map((parte) => {
      const [clave, ...valor] = parte.trim().split('=');
      return [clave, valor.join('=')];
    }),
  ) as { ts?: string; v1?: string };
  if (!partes.ts || !partes.v1 || !/^[0-9a-f]{64}$/i.test(partes.v1)) {
    return false;
  }

  let manifiesto = '';
  if (idDato) {
    manifiesto += `id:${/^[a-z0-9]+$/i.test(idDato) ? idDato.toLowerCase() : idDato};`;
  }
  if (idPedido) {
    manifiesto += `request-id:${idPedido};`;
  }
  manifiesto += `ts:${partes.ts};`;

  const esperada = createHmac('sha256', secreto).update(manifiesto).digest();
  return timingSafeEqual(esperada, Buffer.from(partes.v1, 'hex'));
}
