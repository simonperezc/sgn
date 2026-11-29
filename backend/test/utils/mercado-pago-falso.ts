import { createHmac } from 'node:crypto';
import type {
  MercadoPagoCliente,
  PagoMercadoPago,
  PreferenciaCreada,
  PreferenciaNueva,
} from '../../src/nucleo/pagos/mercado-pago.cliente';

/** Clave de las notificaciones en las pruebas (nunca la real). */
export const SECRETO_WEBHOOK = 'secreto-de-prueba';

/** Mercado Pago simulado: guarda las preferencias y responde los pagos que se le cargan. */
export class MercadoPagoFalso implements MercadoPagoCliente {
  activo = true;
  /** Simula que la API de Mercado Pago no responde (CP-S4-37). */
  caido = false;
  readonly preferencias: PreferenciaNueva[] = [];
  readonly pagos = new Map<string, PagoMercadoPago>();
  consultas = 0;

  configurado(): boolean {
    return this.activo;
  }

  crearPreferencia(datos: PreferenciaNueva): Promise<PreferenciaCreada> {
    if (this.caido) {
      return Promise.reject(new Error('Mercado Pago respondió 503'));
    }
    this.preferencias.push(datos);
    const id = `pref-${this.preferencias.length}`;
    return Promise.resolve({
      id,
      urlPago: `https://www.mercadopago.com.uy/checkout/v1/redirect?pref_id=${id}`,
    });
  }

  obtenerPago(id: string): Promise<PagoMercadoPago> {
    this.consultas++;
    const pago = this.pagos.get(id);
    return pago
      ? Promise.resolve(pago)
      : Promise.reject(new Error('Mercado Pago respondió 404'));
  }

  /** Carga un pago con el resultado indicado para la última preferencia de una referencia. */
  pagar(id: string, referencia: string, estado: string, monto: number): void {
    this.pagos.set(id, { id, estado, referencia, monto });
  }
}

/** Firma como lo hace Mercado Pago (x-signature) para una notificación de pago. */
export function firmar(
  idDato: string,
  idPedido: string,
  ts = String(Date.now()),
  secreto = SECRETO_WEBHOOK,
): string {
  const v1 = createHmac('sha256', secreto)
    .update(`id:${idDato.toLowerCase()};request-id:${idPedido};ts:${ts};`)
    .digest('hex');
  return `ts=${ts},v1=${v1}`;
}
