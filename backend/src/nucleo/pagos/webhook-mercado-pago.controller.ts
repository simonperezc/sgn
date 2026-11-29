import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { firmaValida } from './firma-webhook';
import { PagosService } from './pagos.service';

/**
 * Notificaciones de Mercado Pago (Webhooks, evento "Pagos"). Solo se aceptan
 * con firma válida (CP-S4-36); el estado se consulta a la API de Mercado Pago.
 */
@Controller('webhooks/mercadopago')
export class WebhookMercadoPagoController {
  private readonly logger = new Logger(WebhookMercadoPagoController.name);

  constructor(
    private readonly pagos: PagosService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @HttpCode(200)
  async recibir(
    @Headers('x-signature') firma: string | undefined,
    @Headers('x-request-id') idPedido: string | undefined,
    @Query() consulta: Record<string, unknown>,
    @Body() cuerpo: { type?: unknown; data?: { id?: unknown } } = {},
  ) {
    const idDato =
      typeof consulta['data.id'] === 'string' ? consulta['data.id'] : undefined;
    const valida = firmaValida({
      firma,
      idPedido,
      idDato,
      secreto: this.config.get<string>('MP_WEBHOOK_SECRET') ?? '',
    });
    if (!valida) {
      this.logger.warn(
        'Notificación de Mercado Pago con firma inválida: se ignora',
      );
      throw new UnauthorizedException('Notificación no válida');
    }
    const tipo = consulta.type ?? cuerpo?.type;
    if (tipo === 'payment' && idDato) {
      // Si falla (por ejemplo, Mercado Pago no responde), el 500 hace que Mercado Pago reintente.
      await this.pagos.procesar(idDato);
    }
    return { recibida: true };
  }
}
