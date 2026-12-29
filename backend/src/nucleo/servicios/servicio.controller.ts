import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import type { AccesoNegocio } from '../negocios/negocio-acceso.guard';
import {
  AccesoActual,
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
} from '../negocios/negocio-acceso.guard';
import { ServicioService } from './servicio.service';
import type { DatosServicio } from './servicio.service';

@Controller('negocios/:negocioId/servicios')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
export class ServicioController {
  constructor(private readonly servicios: ServicioService) {}

  /** La agenda también los lee para dar turnos (CP-S5-14). */
  @Get()
  @PermitirEmpleados('servicios', 'agenda')
  listar(@NegocioActual() negocio: Negocio) {
    return this.servicios.listar(negocio.id);
  }

  @Post()
  @PermitirEmpleados('servicios')
  crear(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Body() datos: DatosServicio = {},
  ) {
    this.servicios.exigirHorarioDelDueno(datos ?? {}, acceso);
    return this.servicios.crear(negocio.id, datos ?? {});
  }

  @Patch(':servicioId')
  @PermitirEmpleados('servicios')
  actualizar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('servicioId', ParseUUIDPipe) servicioId: string,
    @Body() datos: DatosServicio = {},
  ) {
    this.servicios.exigirHorarioDelDueno(datos ?? {}, acceso);
    return this.servicios.actualizar(negocio, servicioId, datos ?? {});
  }

  @Delete(':servicioId')
  @PermitirEmpleados('servicios')
  @HttpCode(204)
  async eliminar(
    @NegocioActual() negocio: Negocio,
    @Param('servicioId', ParseUUIDPipe) servicioId: string,
  ): Promise<void> {
    await this.servicios.eliminar(negocio.id, servicioId);
  }
}
