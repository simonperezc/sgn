import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { CierreService } from './cierre.service';
import type { DatosCierre } from './cierre.service';
import { TurnoService } from './turno.service';
import type { DatosTurno } from './turno.service';

@Controller('negocios/:negocioId/turnos')
/** Agenda: el dueño y los empleados con el panel de agenda (RF-55). */
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
@PermitirEmpleados('agenda')
export class TurnoController {
  constructor(
    private readonly turnos: TurnoService,
    private readonly cierres: CierreService,
  ) {}

  /** Antes de ':turnoId' para que no se tome como un id. */
  @Get('pendientes-cierre')
  pendientesDeCierre(@NegocioActual() negocio: Negocio) {
    return this.cierres.pendientes(negocio.id);
  }

  @Get()
  listar(@NegocioActual() negocio: Negocio, @Query('fecha') fecha?: string) {
    return this.turnos.listar(negocio.id, fecha);
  }

  @Post()
  crear(@NegocioActual() negocio: Negocio, @Body() datos: DatosTurno = {}) {
    return this.turnos.crear(negocio, datos ?? {});
  }

  @Patch(':turnoId')
  actualizar(
    @NegocioActual() negocio: Negocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosTurno = {},
  ) {
    return this.turnos.actualizar(negocio, turnoId, datos ?? {});
  }

  @Post(':turnoId/cancelar')
  @HttpCode(200)
  cancelar(
    @NegocioActual() negocio: Negocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
  ) {
    return this.turnos.cancelar(negocio, turnoId);
  }

  /** CU 22: cerrar con resultado y nota opcional. */
  @Post(':turnoId/cierre')
  @HttpCode(200)
  cerrar(
    @NegocioActual() negocio: Negocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosCierre = {},
  ) {
    return this.cierres.cerrar(negocio, turnoId, datos ?? {});
  }

  /** CU 22 (1b): solo la nota de un turno cerrado. */
  @Patch(':turnoId/cierre')
  editarNotaDeCierre(
    @NegocioActual() negocio: Negocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosCierre = {},
  ) {
    return this.cierres.editarNota(negocio, turnoId, datos ?? {});
  }

  /** RF-100: devolución registrada del pago de un turno cancelado. */
  @Post(':turnoId/devolucion')
  @HttpCode(200)
  devolver(
    @NegocioActual() negocio: Negocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
  ) {
    return this.cierres.devolver(negocio, turnoId);
  }

  /** Cobro en efectivo registrado desde el turno, con su ingreso. */
  @Post(':turnoId/cobro')
  @HttpCode(200)
  cobrar(
    @NegocioActual() negocio: Negocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosCierre = {},
  ) {
    return this.cierres.cobrar(negocio, turnoId, datos ?? {});
  }
}
