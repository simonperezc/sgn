import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LIMITE_RESERVAS, LimitePeticionesGuard } from './limite-peticiones';
import { PagosService } from '../pagos/pagos.service';
import { ReservaPublicaService } from './reserva-publica.service';
import type { DatosReserva } from './reserva-publica.service';

/**
 * Formulario público de reserva (CU 7). Sin sesión: solo expone datos públicos
 * del negocio y sus horarios libres, nunca datos de otros turnos o clientes.
 */
@Controller('publico/negocios/:negocioId')
@UseGuards(LimitePeticionesGuard)
export class ReservaPublicaController {
  constructor(
    private readonly reservas: ReservaPublicaService,
    private readonly pagos: PagosService,
  ) {}

  @Get()
  negocio(@Param('negocioId') negocioId: string) {
    return this.reservas.negocio(negocioId);
  }

  @Get('foto')
  @Header('X-Content-Type-Options', 'nosniff')
  async foto(@Param('negocioId') negocioId: string) {
    const foto = await this.reservas.foto(negocioId);
    return new StreamableFile(foto.datos, { type: foto.tipo });
  }

  @Get('disponibilidad')
  disponibilidad(
    @Param('negocioId') negocioId: string,
    @Query('servicioId') servicioId: unknown,
    @Query('fecha') fecha: unknown,
    @Query('profesionalId') profesionalId?: unknown,
  ) {
    return this.reservas.disponibilidad(
      negocioId,
      servicioId,
      fecha,
      profesionalId,
    );
  }

  @Get('politica')
  politica(@Param('negocioId') negocioId: string) {
    return this.reservas.politica(negocioId);
  }

  /** Crear una reserva tiene un límite más estricto que consultar. */
  @Post('reservas')
  @Throttle({ default: { limit: LIMITE_RESERVAS, ttl: 60_000 } })
  reservar(
    @Param('negocioId') negocioId: string,
    @Body() datos: DatosReserva = {},
  ) {
    return this.reservas.reservar(negocioId, datos ?? {});
  }

  /**
   * Estado de una reserva, para la página de vuelta de Mercado Pago. Con
   * payment_id (lo agrega Mercado Pago al volver) se consulta el pago antes.
   */
  @Get('reservas/:reservaId')
  estadoReserva(
    @Param('negocioId') negocioId: string,
    @Param('reservaId') reservaId: string,
    @Query('payment_id') idPagoMp: unknown,
  ) {
    return this.pagos.estadoReserva(negocioId, reservaId, idPagoMp);
  }
}
