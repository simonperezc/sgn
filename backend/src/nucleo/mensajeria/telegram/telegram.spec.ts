import { normalizarTelefono } from '../../clientes/telefono';
import { fechaCorta, minutosHasta } from '../bot/bot-formato';
import { leerActualizacion } from './telegram-actualizacion';
import { tecladoTelegram } from './telegram-api';
import { secretoValido } from './webhook-telegram.controller';

describe('Bot de Telegram: piezas sin base de datos (CU 9)', () => {
  it('CP-S5-26: el teléfono del contacto se reconoce como el mismo cliente tras normalizarlo', () => {
    const registrado = '+59899123456';

    for (const telefono of ['099 123 456', '59899123456', '+59899123456']) {
      expect(normalizarTelefono(telefono)).toBe(registrado);
    }
  });

  it('lee mensajes de texto, contactos y toques de botones de chats privados', () => {
    const chat = { id: 111, type: 'private' };
    const from = { id: 111 };

    expect(
      leerActualizacion({
        update_id: 5,
        message: { chat, from, text: '/start x' },
      }),
    ).toEqual({
      idActualizacion: 5,
      chatId: '111',
      remitenteId: '111',
      texto: '/start x',
    });
    expect(
      leerActualizacion({
        update_id: 6,
        message: {
          chat,
          from,
          contact: { phone_number: '598991', user_id: 222 },
        },
      }),
    ).toMatchObject({ contacto: { telefono: '598991', usuarioId: '222' } });
    expect(
      leerActualizacion({
        update_id: 7,
        callback_query: { id: 'q', from, data: 'cons:si', message: { chat } },
      }),
    ).toMatchObject({ chatId: '111', boton: { id: 'q', dato: 'cons:si' } });
  });

  it('ignora grupos, notificaciones sin número y cuerpos inválidos', () => {
    expect(
      leerActualizacion({
        update_id: 1,
        message: {
          chat: { id: -5, type: 'group' },
          from: { id: 1 },
          text: 'hola',
        },
      }),
    ).toBeNull();
    expect(leerActualizacion({ message: {} })).toBeNull();
    expect(leerActualizacion(null)).toBeNull();
    expect(leerActualizacion('x')).toBeNull();
  });

  it('CP-S5-45: compara el secreto del webhook en tiempo constante y rechaza la falta de secreto', () => {
    expect(secretoValido('abc', 'abc')).toBe(true);
    expect(secretoValido('abd', 'abc')).toBe(false);
    expect(secretoValido('ab', 'abc')).toBe(false);
    expect(secretoValido(undefined, 'abc')).toBe(false);
    expect(secretoValido('abc', undefined)).toBe(false);
  });

  it('arma los teclados de Telegram: botones, enlaces y pedido de contacto', () => {
    expect(
      tecladoTelegram({
        texto: 'x',
        botones: [
          [
            { texto: 'A', dato: 'a' },
            { texto: 'Pagar', url: 'https://mp' },
          ],
        ],
      }),
    ).toEqual({
      inline_keyboard: [
        [
          { text: 'A', callback_data: 'a' },
          { text: 'Pagar', url: 'https://mp' },
        ],
      ],
    });
    expect(
      tecladoTelegram({ texto: 'x', pedirContacto: 'Compartir' }),
    ).toMatchObject({
      keyboard: [[{ text: 'Compartir', request_contact: true }]],
    });
    expect(tecladoTelegram({ texto: 'x' })).toEqual({ remove_keyboard: true });
  });

  it('calcula los minutos hasta un turno con la hora de Uruguay (RF-35)', () => {
    const ahora = { fecha: '2026-12-14', hora: '21:30' };

    expect(minutosHasta('2026-12-15', '20:30', ahora)).toBe(23 * 60);
    expect(minutosHasta('2026-12-15', '20:29:00', ahora)).toBe(23 * 60 - 1);
    expect(minutosHasta('2026-12-14', '21:00', ahora)).toBe(-30);
    expect(
      minutosHasta('2027-01-01', '09:00', {
        fecha: '2026-12-31',
        hora: '09:00',
      }),
    ).toBe(1440);
  });

  it('muestra las fechas en español', () => {
    expect(fechaCorta('2026-12-16')).toBe('mié 16/12');
  });
});
