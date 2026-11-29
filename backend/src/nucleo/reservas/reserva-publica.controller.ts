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
import { ReservaPublicaService } from './reserva-publica.service';
import type { DatosReserva } from './reserva-publica.service';

/**
 * Formulario público de reserva (CU 7). Sin sesión: solo expone datos públicos
 * del negocio y sus horarios libres, nunca datos de otros turnos o clientes.
 */
@Controller('publico/negocios/:negocioId')
@UseGuards(LimitePeticionesGuard)
export class ReservaPublicaController {
  constructor(private readonly reservas: ReservaPublicaService) {}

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
  ) {
    return this.reservas.disponibilidad(negocioId, servicioId, fecha);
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
}
