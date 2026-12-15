import { Module } from '@nestjs/common';
import { NucleoModule } from '../nucleo.module';
import { PagosModule } from '../pagos/pagos.module';
import { ReservasModule } from '../reservas/reservas.module';
import { BotService } from './bot/bot.service';
import { RecordatoriosService } from './recordatorios/recordatorios.service';
import { RecordatoriosTarea } from './recordatorios/recordatorios.tarea';
import { CANAL_MENSAJERIA } from './canal-mensajeria';
import { TelegramApi } from './telegram/telegram-api';
import { WebhookTelegramController } from './telegram/webhook-telegram.controller';

/**
 * Bot de reservas por mensajería (CU 9). El canal se inyecta por su
 * interfaz (RNF-27): hoy Telegram.
 */
@Module({
  imports: [NucleoModule, ReservasModule, PagosModule],
  controllers: [WebhookTelegramController],
  providers: [
    TelegramApi,
    { provide: CANAL_MENSAJERIA, useExisting: TelegramApi },
    BotService,
    RecordatoriosService,
    RecordatoriosTarea,
  ],
  exports: [BotService, CANAL_MENSAJERIA],
})
export class MensajeriaModule {}
