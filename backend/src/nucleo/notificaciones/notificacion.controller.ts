import { Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import {
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
} from '../negocios/negocio-acceso.guard';
import { NotificacionService } from './notificacion.service';

/** Notificaciones del negocio (RF-36): el dueño y los empleados con agenda. */
@Controller('negocios/:negocioId/notificaciones')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
@PermitirEmpleados('agenda')
export class NotificacionController {
  constructor(private readonly notificaciones: NotificacionService) {}

  @Get()
  listar(@NegocioActual() negocio: Negocio) {
    return this.notificaciones.listar(negocio);
  }

  @Post('leidas')
  @HttpCode(204)
  async marcarLeidas(@NegocioActual() negocio: Negocio): Promise<void> {
    await this.notificaciones.marcarLeidas(negocio);
  }
}
