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
import type { AccesoNegocio } from '../negocios/negocio-acceso.guard';
import {
  AccesoActual,
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
} from '../negocios/negocio-acceso.guard';
import { CierreService } from './cierre.service';
import type { DatosCierre } from './cierre.service';
import { TurnosAResolverService } from './turnos-a-resolver.service';
import { TurnoService } from './turno.service';
import type { DatosTurno } from './turno.service';

@Controller('negocios/:negocioId/turnos')
/**
 * Agenda: el dueño y los empleados con el panel de agenda (RF-55). El empleado
 * que atiende turnos solo accede a los suyos (RF-105).
 */
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
@PermitirEmpleados('agenda')
export class TurnoController {
  constructor(
    private readonly turnos: TurnoService,
    private readonly cierres: CierreService,
    private readonly afectados: TurnosAResolverService,
  ) {}

  /** Antes de ':turnoId' para que no se tome como un id. */
  @Get('pendientes-cierre')
  pendientesDeCierre(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
  ) {
    return this.cierres.pendientes(negocio.id, acceso.agendaPropia);
  }

  /** CU 25: turnos dentro de un cierre o de una ausencia. */
  @Get('a-resolver')
  aResolver(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Query('profesionalId') bajaDe?: string,
  ) {
    return this.afectados.listar(negocio, acceso.agendaPropia, bajaDe);
  }

  @Post('a-resolver/cancelar')
  @HttpCode(200)
  cancelarAfectados(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Body() datos: { turnoIds?: unknown; bajaDe?: unknown } = {},
  ) {
    return this.afectados.cancelar(
      negocio,
      datos?.turnoIds,
      acceso.agendaPropia,
      datos?.bajaDe,
    );
  }

  /** RF-107: con `profesionalId` nulo, a cualquiera que pueda. */
  @Post('a-resolver/reasignar')
  @HttpCode(200)
  reasignar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Body() datos: { turnoIds?: unknown; profesionalId?: unknown } = {},
  ) {
    return this.afectados.reasignar(
      negocio,
      datos?.turnoIds,
      datos?.profesionalId,
      acceso.agendaPropia,
    );
  }

  /** Quiénes atienden, para el filtro y el alta de turnos. */
  @Get('profesionales')
  profesionales(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
  ) {
    return this.turnos.profesionales(negocio, acceso.agendaPropia);
  }

  @Get()
  listar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Query('fecha') fecha?: string,
    @Query('profesionalId') profesionalId?: string,
  ) {
    return this.turnos.listar(
      negocio.id,
      fecha,
      acceso.agendaPropia ?? profesionalId,
    );
  }

  @Post()
  crear(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Body() datos: DatosTurno = {},
  ) {
    return this.turnos.crear(negocio, datos ?? {}, acceso.agendaPropia);
  }

  @Patch(':turnoId')
  actualizar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosTurno = {},
  ) {
    return this.turnos.actualizar(
      negocio,
      turnoId,
      datos ?? {},
      acceso.agendaPropia,
    );
  }

  @Post(':turnoId/cancelar')
  @HttpCode(200)
  cancelar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
  ) {
    return this.turnos.cancelar(negocio, turnoId, acceso.agendaPropia);
  }

  /** CU 22: cerrar con resultado y nota opcional. */
  @Post(':turnoId/cierre')
  @HttpCode(200)
  cerrar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosCierre = {},
  ) {
    return this.cierres.cerrar(
      negocio,
      turnoId,
      datos ?? {},
      acceso.agendaPropia,
    );
  }

  /** CU 22 (1b): solo la nota de un turno cerrado. */
  @Patch(':turnoId/cierre')
  editarNotaDeCierre(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosCierre = {},
  ) {
    return this.cierres.editarNota(
      negocio,
      turnoId,
      datos ?? {},
      acceso.agendaPropia,
    );
  }

  /** RF-100: devolución registrada del pago de un turno cancelado. */
  @Post(':turnoId/devolucion')
  @HttpCode(200)
  devolver(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
  ) {
    return this.cierres.devolver(negocio, turnoId, acceso.agendaPropia);
  }

  /** Cobro en efectivo registrado desde el turno, con su ingreso. */
  @Post(':turnoId/cobro')
  @HttpCode(200)
  cobrar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
    @Body() datos: DatosCierre = {},
  ) {
    return this.cierres.cobrar(
      negocio,
      turnoId,
      datos ?? {},
      acceso.agendaPropia,
    );
  }
}
