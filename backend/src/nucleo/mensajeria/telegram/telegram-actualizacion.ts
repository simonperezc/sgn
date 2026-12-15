import type { MensajeEntrante } from '../canal-mensajeria';

interface UsuarioTelegram {
  id: number;
}

interface ChatTelegram {
  id: number;
  type: string;
}

interface MensajeTelegram {
  chat?: ChatTelegram;
  from?: UsuarioTelegram;
  text?: string;
  contact?: { phone_number?: string; user_id?: number };
}

/** Lo que manda Telegram al webhook (solo los campos que se usan). */
export interface ActualizacionTelegram {
  update_id?: number;
  message?: MensajeTelegram;
  callback_query?: {
    id?: string;
    from?: UsuarioTelegram;
    data?: string;
    message?: MensajeTelegram;
  };
}

/**
 * Traduce una notificación de Telegram al mensaje genérico del bot. Solo
 * chats privados, textos, contactos y toques de botones; lo demás se ignora.
 */
export function leerActualizacion(valor: unknown): MensajeEntrante | null {
  const actualizacion = (valor ?? {}) as ActualizacionTelegram;
  if (!Number.isSafeInteger(actualizacion.update_id)) {
    return null;
  }
  const idActualizacion = actualizacion.update_id as number;

  const toque = actualizacion.callback_query;
  if (toque) {
    const chat = toque.message?.chat;
    if (
      !chat ||
      chat.type !== 'private' ||
      !toque.from ||
      typeof toque.id !== 'string' ||
      typeof toque.data !== 'string'
    ) {
      return null;
    }
    return {
      idActualizacion,
      chatId: String(chat.id),
      remitenteId: String(toque.from.id),
      boton: { id: toque.id, dato: toque.data },
    };
  }

  const mensaje = actualizacion.message;
  if (!mensaje?.chat || mensaje.chat.type !== 'private' || !mensaje.from) {
    return null;
  }
  const base = {
    idActualizacion,
    chatId: String(mensaje.chat.id),
    remitenteId: String(mensaje.from.id),
  };
  if (mensaje.contact && typeof mensaje.contact.phone_number === 'string') {
    return {
      ...base,
      contacto: {
        telefono: mensaje.contact.phone_number,
        usuarioId:
          typeof mensaje.contact.user_id === 'number'
            ? String(mensaje.contact.user_id)
            : null,
      },
    };
  }
  if (typeof mensaje.text === 'string') {
    return { ...base, texto: mensaje.text };
  }
  // Fotos, audios, stickers…: se responde con la ayuda.
  return { ...base, texto: '' };
}
