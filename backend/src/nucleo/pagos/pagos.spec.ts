import { createHmac } from 'node:crypto';
import { EstadoPago } from '../entities/enums';
import { firmaValida } from './firma-webhook';
import { cuerpoPreferencia } from './mercado-pago.cliente';
import { estadoDePago } from './pagos.service';

const SECRETO = 'clave-de-prueba';

function firmar(manifiesto: string, ts = '1742505638683'): string {
  return `ts=${ts},v1=${createHmac('sha256', SECRETO).update(manifiesto).digest('hex')}`;
}

describe('Firma de las notificaciones de Mercado Pago (CP-S4-36)', () => {
  const idPedido = 'bb56a2f1-6aae-46ac-982e-9dcd3581d08e';

  it('acepta una firma hecha con la clave secreta sobre data.id, x-request-id y ts', () => {
    const firma = firmar(`id:123456;request-id:${idPedido};ts:1742505638683;`);
    expect(
      firmaValida({ firma, idPedido, idDato: '123456', secreto: SECRETO }),
    ).toBe(true);
  });

  it('rechaza una firma alterada, de otra clave, de otro pago, mal formada o ausente', () => {
    const firma = firmar(`id:123456;request-id:${idPedido};ts:1742505638683;`);
    const base = { firma, idPedido, idDato: '123456', secreto: SECRETO };

    expect(
      firmaValida({
        ...base,
        firma: firma.replace(/.$/, (c) => (c === '0' ? '1' : '0')),
      }),
    ).toBe(false);
    expect(firmaValida({ ...base, secreto: 'otra-clave' })).toBe(false);
    expect(firmaValida({ ...base, idDato: '999999' })).toBe(false);
    expect(firmaValida({ ...base, firma: 'ts=1,v1=no-es-hex' })).toBe(false);
    expect(firmaValida({ ...base, firma: undefined })).toBe(false);
    expect(firmaValida({ ...base, secreto: '' })).toBe(false);
  });

  it('usa data.id en minúsculas si es alfanumérico y omite las partes que faltan', () => {
    const firma = firmar('id:abc123;ts:1742505638683;');
    expect(
      firmaValida({
        firma,
        idPedido: undefined,
        idDato: 'ABC123',
        secreto: SECRETO,
      }),
    ).toBe(true);
  });
});

describe('Estado de un pago de Mercado Pago (RF-38, RF-40)', () => {
  it.each([
    ['approved', EstadoPago.APROBADO],
    ['rejected', EstadoPago.RECHAZADO],
    ['cancelled', EstadoPago.RECHAZADO],
    ['refunded', EstadoPago.RECHAZADO],
    ['pending', EstadoPago.PENDIENTE],
    ['in_process', EstadoPago.PENDIENTE],
  ])('%s → %s', (estadoMp, esperado) => {
    expect(estadoDePago(estadoMp)).toBe(esperado);
  });
});

describe('Preferencia de Checkout Pro', () => {
  const vence = new Date('2026-12-01T12:15:00Z');
  const datos = {
    titulo: 'Consulta - Consultorio',
    monto: 1500,
    referencia: 'b3a1c2d4-0000-4000-8000-000000000001',
    vence,
    urlVuelta: 'https://sgn.ejemplo.uy/reservar/x/resultado?reserva=y',
  };

  it('cobra el precio en pesos, vence con la retención y excluye redes de cobranza', () => {
    const cuerpo = cuerpoPreferencia(datos);

    expect(cuerpo.items).toEqual([
      {
        title: 'Consulta - Consultorio',
        quantity: 1,
        currency_id: 'UYU',
        unit_price: 1500,
      },
    ]);
    expect(cuerpo.external_reference).toBe(datos.referencia);
    expect(cuerpo.expires).toBe(true);
    expect(cuerpo.expiration_date_to).toBe(vence.toISOString());
    expect(cuerpo.payment_methods.excluded_payment_types).toEqual([
      { id: 'ticket' },
      { id: 'atm' },
    ]);
    expect(cuerpo.auto_return).toBe('approved');
  });

  it('sin HTTPS (desarrollo local) no pide la vuelta automática', () => {
    const cuerpo = cuerpoPreferencia({
      ...datos,
      urlVuelta: 'http://localhost:5173/reservar/x/resultado',
    });
    expect(cuerpo).not.toHaveProperty('auto_return');
  });
});
