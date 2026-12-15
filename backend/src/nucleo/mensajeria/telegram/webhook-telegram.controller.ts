import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { BotService } from '../bot/bot.service';
import { leerActualizacion } from './telegram-actualizacion';

/** true si el secreto recibido es el configurado (comparación en tiempo constante). */
export function secretoValido(
  recibido: string | undefined,
  esperado: string | undefined,
): boolean {
  if (!recibido || !esperado) {
    return false;
  }
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Webhook del bot de Telegram (CU 9). Solo acepta notificaciones con el
 * secreto que se registró en Telegram (CP-S5-45); sin él no hace nada.
 */
@Controller('webhooks/telegram')
export class WebhookTelegramController {
  constructor(
    private readonly bot: BotService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @HttpCode(200)
  async recibir(
    @Headers('x-telegram-bot-api-secret-token') secreto: string | undefined,
    @Body() cuerpo: unknown,
  ): Promise<{ ok: true }> {
    if (
      !secretoValido(
        secreto,
        this.config.get<string>('TELEGRAM_WEBHOOK_SECRET'),
      )
    ) {
      throw new UnauthorizedException();
    }
    const mensaje = leerActualizacion(cuerpo);
    if (mensaje) {
      await this.bot.procesar(mensaje);
    }
    return { ok: true };
  }
}
