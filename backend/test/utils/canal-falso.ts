import {
  CanalNoDisponibleError,
  type CanalMensajeria,
  type MensajeSaliente,
} from '../../src/nucleo/mensajeria/canal-mensajeria';

/** Secreto del webhook de Telegram en las pruebas (nunca el real). */
export const SECRETO_TELEGRAM = 'secreto-telegram-de-prueba';

/** Canal de mensajería simulado: guarda lo que el bot envía (sin red). */
export class CanalFalso implements CanalMensajeria {
  readonly nombre = 'TELEGRAM';
  /** Simula que la API de Telegram no responde (CP-S5-47). */
  caido = false;
  readonly enviados: { chatId: string; mensaje: MensajeSaliente }[] = [];

  configurado(): boolean {
    return true;
  }

  enviar(chatId: string, mensaje: MensajeSaliente): Promise<void> {
    if (this.caido) {
      return Promise.reject(
        new CanalNoDisponibleError('sendMessage: HTTP 502'),
      );
    }
    this.enviados.push({ chatId, mensaje });
    return Promise.resolve();
  }

  confirmarBoton(): Promise<void> {
    return this.caido
      ? Promise.reject(new CanalNoDisponibleError('answerCallbackQuery'))
      : Promise.resolve();
  }

  /** Mensajes enviados a un chat, en orden. */
  de(chatId: string): MensajeSaliente[] {
    return this.enviados
      .filter((enviado) => enviado.chatId === chatId)
      .map((enviado) => enviado.mensaje);
  }

  ultimo(chatId: string): MensajeSaliente {
    const mensajes = this.de(chatId);
    return mensajes[mensajes.length - 1];
  }

  vaciar(): void {
    this.enviados.length = 0;
  }
}
