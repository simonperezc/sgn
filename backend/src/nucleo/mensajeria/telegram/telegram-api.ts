import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CanalMensajeria,
  CanalNoDisponibleError,
  MensajeSaliente,
} from '../canal-mensajeria';

const API = 'https://api.telegram.org';
const ESPERA_MS = 10_000;

/** Formato de Telegram para los botones y el pedido de contacto. */
export function tecladoTelegram(mensaje: MensajeSaliente): object | undefined {
  if (mensaje.pedirContacto) {
    return {
      keyboard: [[{ text: mensaje.pedirContacto, request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    };
  }
  if (mensaje.botones?.length) {
    return {
      inline_keyboard: mensaje.botones.map((fila) =>
        fila.map((boton) =>
          boton.url
            ? { text: boton.texto, url: boton.url }
            : { text: boton.texto, callback_data: boton.dato },
        ),
      ),
    };
  }
  // Saca el teclado de "Compartir mi teléfono" si había quedado visible.
  return { remove_keyboard: true };
}

/**
 * Telegram Bot API (RNF-27). El token va solo en la variable
 * TELEGRAM_BOT_TOKEN; nunca se registra en los logs ni en los errores.
 */
@Injectable()
export class TelegramApi implements CanalMensajeria, OnApplicationBootstrap {
  readonly nombre = 'TELEGRAM';
  private readonly logger = new Logger(TelegramApi.name);

  constructor(private readonly config: ConfigService) {}

  private get token(): string | undefined {
    return this.config.get<string>('TELEGRAM_BOT_TOKEN') || undefined;
  }

  configurado(): boolean {
    return this.token !== undefined;
  }

  async enviar(chatId: string, mensaje: MensajeSaliente): Promise<void> {
    await this.llamar('sendMessage', {
      chat_id: chatId,
      text: mensaje.texto,
      reply_markup: tecladoTelegram(mensaje),
      link_preview_options: { is_disabled: true },
    });
  }

  async confirmarBoton(idBoton: string): Promise<void> {
    await this.llamar('answerCallbackQuery', { callback_query_id: idBoton });
  }

  /**
   * Al arrancar, registra el webhook con su secreto (CP-S5-45) si están
   * TELEGRAM_WEBHOOK_URL y TELEGRAM_WEBHOOK_SECRET. Si falla, el resto del
   * sistema sigue funcionando (RNF-27).
   */
  async onApplicationBootstrap(): Promise<void> {
    const url = this.config.get<string>('TELEGRAM_WEBHOOK_URL');
    const secreto = this.config.get<string>('TELEGRAM_WEBHOOK_SECRET');
    if (!this.configurado() || !url || !secreto) {
      return;
    }
    try {
      await this.llamar('setWebhook', {
        url,
        secret_token: secreto,
        allowed_updates: ['message', 'callback_query'],
      });
      this.logger.log('Webhook de Telegram registrado');
    } catch (error) {
      this.logger.error(
        `No se pudo registrar el webhook de Telegram: ${(error as Error).message}`,
      );
    }
  }

  private async llamar(metodo: string, cuerpo: object): Promise<void> {
    const token = this.token;
    if (!token) {
      throw new CanalNoDisponibleError('sin configurar');
    }
    let respuesta: Response;
    try {
      respuesta = await fetch(`${API}/bot${token}/${metodo}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(ESPERA_MS),
      });
    } catch {
      // Sin el error original: su mensaje podría incluir la URL con el token.
      throw new CanalNoDisponibleError(`${metodo}: sin respuesta`);
    }
    if (!respuesta.ok) {
      throw new CanalNoDisponibleError(`${metodo}: HTTP ${respuesta.status}`);
    }
  }
}
