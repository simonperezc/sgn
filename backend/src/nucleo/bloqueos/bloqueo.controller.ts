import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import {
  NegocioAccesoGuard,
  NegocioActual,
} from '../negocios/negocio-acceso.guard';
import { BloqueoService } from './bloqueo.service';
import type { DatosBloqueo } from './bloqueo.service';

/**
 * Cierres y ausencias (CU 25). Sin @PermitirEmpleados: solo el dueño los
 * registra (CP-S6-60).
 */
@Controller('negocios/:negocioId/bloqueos')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
export class BloqueoController {
  constructor(private readonly bloqueos: BloqueoService) {}

  @Get()
  listar(@NegocioActual() negocio: Negocio) {
    return this.bloqueos.listar(negocio);
  }

  @Post('cierres')
  cerrar(@NegocioActual() negocio: Negocio, @Body() datos: DatosBloqueo = {}) {
    return this.bloqueos.cerrar(negocio, datos ?? {});
  }

  @Delete('cierres/:id')
  @HttpCode(204)
  async quitarCierre(
    @NegocioActual() negocio: Negocio,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.bloqueos.quitarCierre(negocio, id);
  }

  @Post('ausencias')
  ausentar(
    @NegocioActual() negocio: Negocio,
    @Body() datos: DatosBloqueo = {},
  ) {
    return this.bloqueos.ausentar(negocio, datos ?? {});
  }

  @Delete('ausencias/:id')
  @HttpCode(204)
  async quitarAusencia(
    @NegocioActual() negocio: Negocio,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.bloqueos.quitarAusencia(negocio, id);
  }
}
