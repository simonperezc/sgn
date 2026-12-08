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
  UseGuards,
} from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import {
  NegocioAccesoGuard,
  NegocioActual,
} from '../negocios/negocio-acceso.guard';
import { EmpleadoService } from './empleado.service';
import type { DatosEmpleado } from './empleado.service';

/**
 * Panel de empleados (CU 13). Sin @PermitirEmpleados: solo el dueño gestiona
 * empleados y permisos (CP-S5-12).
 */
@Controller('negocios/:negocioId/empleados')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
export class EmpleadoController {
  constructor(private readonly empleados: EmpleadoService) {}

  @Get()
  panel(@NegocioActual() negocio: Negocio) {
    return this.empleados.panel(negocio);
  }

  @Post()
  agregar(
    @NegocioActual() negocio: Negocio,
    @Body() datos: DatosEmpleado = {},
  ) {
    return this.empleados.agregar(negocio, datos ?? {});
  }

  /** Antes de ':empleadoId' para que no se tome como un id. */
  @Put('paneles-defecto')
  cambiarPanelesDefecto(
    @NegocioActual() negocio: Negocio,
    @Body() datos: DatosEmpleado = {},
  ) {
    return this.empleados.cambiarPanelesDefecto(negocio, datos ?? {});
  }

  @Patch(':empleadoId')
  cambiarPaneles(
    @NegocioActual() negocio: Negocio,
    @Param('empleadoId', ParseUUIDPipe) empleadoId: string,
    @Body() datos: DatosEmpleado = {},
  ) {
    return this.empleados.cambiarPaneles(negocio, empleadoId, datos ?? {});
  }

  @Delete(':empleadoId')
  @HttpCode(204)
  async quitar(
    @NegocioActual() negocio: Negocio,
    @Param('empleadoId', ParseUUIDPipe) empleadoId: string,
  ): Promise<void> {
    await this.empleados.quitar(negocio, empleadoId);
  }
}
