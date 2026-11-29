import { Module } from '@nestjs/common';
import { MERCADO_PAGO, MercadoPagoApi } from './mercado-pago.cliente';
import { PagosService } from './pagos.service';
import { WebhookMercadoPagoController } from './webhook-mercado-pago.controller';

/** Pagos en línea con Mercado Pago Checkout Pro (CU 8). */
@Module({
  controllers: [WebhookMercadoPagoController],
  providers: [
    { provide: MERCADO_PAGO, useClass: MercadoPagoApi },
    PagosService,
  ],
  exports: [MERCADO_PAGO, PagosService],
})
export class PagosModule {}
