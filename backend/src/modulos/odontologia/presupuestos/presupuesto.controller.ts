import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CognitoAuthGuard } from '../../../auth/cognito-auth.guard';
import { Plantilla } from '../../../nucleo/entities/enums';
import { Negocio } from '../../../nucleo/entities/negocio.entity';
import {
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
  PlantillaGuard,
  RequierePlantilla,
} from '../../../nucleo/negocios/negocio-acceso.guard';
import { PresupuestoService } from './presupuesto.service';
import type { DatosPresupuesto } from './presupuesto.service';

/** Presupuestos y pagos parciales (CU 15), con su propio panel (RF-55). */
@Controller('negocios/:negocioId/odontologia')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard, PlantillaGuard)
@RequierePlantilla(Plantilla.ODONTOLOGIA)
@PermitirEmpleados('presupuestos')
export class PresupuestoController {
  constructor(private readonly presupuestos: PresupuestoService) {}

  @Get('presupuestos')
  listar(@NegocioActual() negocio: Negocio) {
    return this.presupuestos.listar(negocio.id);
  }

  @Get('tratamientos/:tratamientoId/presupuesto')
  obtener(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
  ) {
    return this.presupuestos.obtener(negocio.id, tratamientoId);
  }

  @Post('tratamientos/:tratamientoId/presupuesto')
  crear(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Body() datos: DatosPresupuesto = {},
  ) {
    return this.presupuestos.crear(negocio.id, tratamientoId, datos ?? {});
  }

  @Patch('tratamientos/:tratamientoId/presupuesto')
  cambiarMonto(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Body() datos: DatosPresupuesto = {},
  ) {
    return this.presupuestos.cambiarMonto(
      negocio.id,
      tratamientoId,
      datos ?? {},
    );
  }

  /** Aceptado o rechazado por el paciente (RF-62). */
  @Post('tratamientos/:tratamientoId/presupuesto/respuesta')
  @HttpCode(200)
  responder(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Body() datos: { estado?: unknown } = {},
  ) {
    return this.presupuestos.responder(
      negocio.id,
      tratamientoId,
      datos?.estado,
    );
  }

  @Post('tratamientos/:tratamientoId/presupuesto/pagos')
  pagar(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Body() datos: DatosPresupuesto = {},
  ) {
    return this.presupuestos.pagar(negocio.id, tratamientoId, datos ?? {});
  }

  @Post('tratamientos/:tratamientoId/presupuesto/pagos/:pagoId/anular')
  @HttpCode(200)
  anularPago(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Param('pagoId', ParseUUIDPipe) pagoId: string,
  ) {
    return this.presupuestos.anularPago(negocio.id, tratamientoId, pagoId);
  }
}
