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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import {
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
} from '../negocios/negocio-acceso.guard';
import { FinanzasService } from './finanzas.service';
import type { DatosFinanzas } from './finanzas.service';

/** Panel de finanzas del negocio (CU 12): el dueño y los empleados con ese panel (RNF-6, RNF-7). */
@Controller('negocios/:negocioId/finanzas')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
@PermitirEmpleados('finanzas')
export class FinanzasController {
  constructor(private readonly finanzas: FinanzasService) {}

  @Get('resumen')
  resumen(
    @NegocioActual() negocio: Negocio,
    @Query('periodo') periodo?: string,
    @Query('fecha') fecha?: string,
  ) {
    return this.finanzas.resumen(negocio.id, periodo, fecha);
  }

  @Post('movimientos')
  crear(@NegocioActual() negocio: Negocio, @Body() datos: DatosFinanzas = {}) {
    return this.finanzas.crear(negocio.id, datos ?? {});
  }

  @Patch('movimientos/:movimientoId')
  actualizar(
    @NegocioActual() negocio: Negocio,
    @Param('movimientoId', ParseUUIDPipe) movimientoId: string,
    @Body() datos: DatosFinanzas = {},
  ) {
    return this.finanzas.actualizar(negocio.id, movimientoId, datos ?? {});
  }

  @Delete('movimientos/:movimientoId')
  @HttpCode(204)
  eliminar(
    @NegocioActual() negocio: Negocio,
    @Param('movimientoId', ParseUUIDPipe) movimientoId: string,
  ) {
    return this.finanzas.eliminar(negocio.id, movimientoId);
  }

  @Get('metas')
  metas(@NegocioActual() negocio: Negocio) {
    return this.finanzas.metas(negocio.id);
  }

  @Put('metas/:periodo')
  definirMeta(
    @NegocioActual() negocio: Negocio,
    @Param('periodo') periodo: string,
    @Body() datos: DatosFinanzas = {},
  ) {
    return this.finanzas.definirMeta(negocio.id, periodo, datos ?? {});
  }

  @Delete('metas/:periodo')
  @HttpCode(204)
  eliminarMeta(
    @NegocioActual() negocio: Negocio,
    @Param('periodo') periodo: string,
  ) {
    return this.finanzas.eliminarMeta(negocio.id, periodo);
  }
}
