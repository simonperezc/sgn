import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CognitoAuthGuard } from '../../auth/cognito-auth.guard';
import { Plantilla } from '../../nucleo/entities/enums';
import { Negocio } from '../../nucleo/entities/negocio.entity';
import {
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
  PlantillaGuard,
  RequierePlantilla,
} from '../../nucleo/negocios/negocio-acceso.guard';
import { AntecedenteService } from './antecedentes/antecedente.service';
import type { DatosAntecedente } from './antecedentes/antecedente.service';

/** Módulo de odontología: solo negocios con esa plantilla (RF-85) y su panel (RF-55). */
@Controller('negocios/:negocioId/odontologia')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard, PlantillaGuard)
@RequierePlantilla(Plantilla.ODONTOLOGIA)
@PermitirEmpleados('tratamientos')
export class OdontologiaController {
  constructor(private readonly antecedentes: AntecedenteService) {}

  /** Los tratamientos (RF-58) se implementan en la próxima tarea. */
  @Get('tratamientos')
  listarTratamientos(): unknown[] {
    return [];
  }

  @Get('pacientes')
  pacientes(@NegocioActual() negocio: Negocio) {
    return this.antecedentes.pacientes(negocio.id);
  }

  /** Ficha odontológica del paciente (CU 14, pasos 1 y 2). */
  @Get('pacientes/:clienteId')
  ficha(
    @NegocioActual() negocio: Negocio,
    @Param('clienteId', ParseUUIDPipe) clienteId: string,
  ) {
    return this.antecedentes.ficha(negocio.id, clienteId);
  }

  /** Alta de un antecedente clínico (RF-57). */
  @Post('pacientes/:clienteId/antecedentes')
  registrarAntecedente(
    @NegocioActual() negocio: Negocio,
    @Param('clienteId', ParseUUIDPipe) clienteId: string,
    @Body() datos: DatosAntecedente = {},
  ) {
    return this.antecedentes.registrar(negocio.id, clienteId, datos ?? {});
  }

  @Patch('pacientes/:clienteId/antecedentes/:antecedenteId')
  actualizarAntecedente(
    @NegocioActual() negocio: Negocio,
    @Param('clienteId', ParseUUIDPipe) clienteId: string,
    @Param('antecedenteId', ParseUUIDPipe) antecedenteId: string,
    @Body() datos: DatosAntecedente = {},
  ) {
    return this.antecedentes.actualizar(
      negocio.id,
      clienteId,
      antecedenteId,
      datos ?? {},
    );
  }
}
