import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import {
  NegocioAccesoGuard,
  NegocioActual,
} from '../negocios/negocio-acceso.guard';
import { ProfesionalService } from './profesional.service';
import type { DatosProfesional } from './profesional.service';

/**
 * Quién atiende turnos y qué servicios realiza (CU 24). Sin
 * @PermitirEmpleados: solo el dueño (CP-S6-60).
 */
@Controller('negocios/:negocioId/profesionales')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard)
export class ProfesionalController {
  constructor(private readonly profesionales: ProfesionalService) {}

  @Get()
  listar(
    @NegocioActual() negocio: Negocio,
    @Query('servicioId') servicioId?: string,
  ) {
    return this.profesionales.listar(negocio, servicioId);
  }

  @Patch(':profesionalId')
  actualizar(
    @NegocioActual() negocio: Negocio,
    @Param('profesionalId', ParseUUIDPipe) profesionalId: string,
    @Body() datos: DatosProfesional = {},
  ) {
    return this.profesionales.actualizar(negocio, profesionalId, datos ?? {});
  }
}
