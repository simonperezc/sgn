import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Token de inyección del cliente de Mercado Pago (las pruebas usan uno simulado). */
export const MERCADO_PAGO = Symbol('MERCADO_PAGO');

export interface PreferenciaNueva {
  /** Lo que ve el cliente en el checkout, por ejemplo "Consulta - Consultorio Pérez". */
  titulo: string;
  /** Precio del servicio en pesos uruguayos. */
  monto: number;
  /** Id de nuestro pago: vuelve en las notificaciones como external_reference. */
  referencia: string;
  /** Hasta cuándo se puede pagar: el fin de la retención del horario. */
  vence: Date;
  /** Página del formulario a la que vuelve el cliente después del checkout. */
  urlVuelta: string;
}

export interface PreferenciaCreada {
  id: string;
  /** URL HTTPS del checkout de Mercado Pago (CP-S4-29). */
  urlPago: string;
}

/** Lo único que se usa de un pago de Mercado Pago; nunca datos de la tarjeta (CP-S4-42). */
export interface PagoMercadoPago {
  id: string;
  /** approved, rejected, cancelled, pending, in_process, refunded, ... */
  estado: string;
  referencia: string | null;
  monto: number;
}

export interface MercadoPagoCliente {
  /** Falso si faltan las credenciales: no se ofrece el pago en línea. */
  configurado(): boolean;
  crearPreferencia(datos: PreferenciaNueva): Promise<PreferenciaCreada>;
  obtenerPago(id: string): Promise<PagoMercadoPago>;
}

const API = 'https://api.mercadopago.com';
const ESPERA_MS = 10_000;

/** Cliente de la API REST de Mercado Pago (Checkout Pro con preferencias). */
@Injectable()
export class MercadoPagoApi implements MercadoPagoCliente {
  constructor(private readonly config: ConfigService) {}

  configurado(): boolean {
    return Boolean(this.config.get<string>('MP_ACCESS_TOKEN'));
  }

  async crearPreferencia(datos: PreferenciaNueva): Promise<PreferenciaCreada> {
    const respuesta = await this.pedir('/checkout/preferences', {
      method: 'POST',
      body: JSON.stringify(cuerpoPreferencia(datos)),
    });
    const preferencia = respuesta as { id: string; init_point: string };
    return { id: preferencia.id, urlPago: preferencia.init_point };
  }

  async obtenerPago(id: string): Promise<PagoMercadoPago> {
    const pago = (await this.pedir(`/v1/payments/${encodeURIComponent(id)}`, {
      method: 'GET',
    })) as {
      id: number | string;
      status: string;
      external_reference: string | null;
      transaction_amount: number;
    };
    return {
      id: String(pago.id),
      estado: pago.status,
      referencia: pago.external_reference ?? null,
      monto: pago.transaction_amount,
    };
  }

  private async pedir(ruta: string, opciones: RequestInit): Promise<unknown> {
    const respuesta = await fetch(`${API}${ruta}`, {
      ...opciones,
      headers: {
        Authorization: `Bearer ${this.config.getOrThrow<string>('MP_ACCESS_TOKEN')}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(ESPERA_MS),
    });
    if (!respuesta.ok) {
      // Sin el cuerpo: puede traer datos de la cuenta. Solo el código.
      throw new Error(`Mercado Pago respondió ${respuesta.status} en ${ruta}`);
    }
    return respuesta.json();
  }
}

/**
 * Preferencia de Checkout Pro. Vence junto con la retención del horario y
 * excluye los pagos en redes de cobranza (Abitab, RedPagos): quedan pendientes
 * durante días, mucho más que la retención de 15 minutos.
 */
export function cuerpoPreferencia(datos: PreferenciaNueva) {
  const https = datos.urlVuelta.startsWith('https://');
  return {
    items: [
      {
        title: datos.titulo,
        quantity: 1,
        currency_id: 'UYU',
        unit_price: datos.monto,
      },
    ],
    external_reference: datos.referencia,
    back_urls: {
      success: datos.urlVuelta,
      failure: datos.urlVuelta,
      pending: datos.urlVuelta,
    },
    // Mercado Pago solo vuelve solo a una URL HTTPS (en local se vuelve con el botón).
    ...(https ? { auto_return: 'approved' } : {}),
    expires: true,
    expiration_date_from: new Date().toISOString(),
    expiration_date_to: datos.vence.toISOString(),
    payment_methods: {
      excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }],
      installments: 1,
    },
  };
}
