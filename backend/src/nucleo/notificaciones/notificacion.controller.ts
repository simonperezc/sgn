import { Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import type { AccesoNegocio } from '../negocios/negocio-acceso.guard';
import {
  AccesoActual,
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
} from '../negocios/negocio-acceso.guard';
import { NotificacionService } from './notificacion.service';

/**
 * Notificaciones del negocio (RF-36): el dueño y los empleados con agenda. El
 * que atiende turnos ve solo las de los suyos (RF-105).
 */
@Controller('negocios/:negocioId/notificaciones')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
@PermitirEmpleados('agenda')
export class NotificacionController {
  constructor(private readonly notificaciones: NotificacionService) {}

  @Get()
  listar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
  ) {
    return this.notificaciones.listar(negocio, acceso.agendaPropia);
  }

  @Post('leidas')
  @HttpCode(204)
  async marcarLeidas(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
  ): Promise<void> {
    await this.notificaciones.marcarLeidas(negocio, acceso.agendaPropia);
  }
}
