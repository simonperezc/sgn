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
import { Identidad } from '../../auth/identidad.decorator';
import type { IdentidadIAM } from '../../auth/identidad-iam';
import { Plantilla } from '../../nucleo/entities/enums';
import { Negocio } from '../../nucleo/entities/negocio.entity';
import type { AccesoNegocio } from '../../nucleo/negocios/negocio-acceso.guard';
import {
  AccesoActual,
  NegocioAccesoGuard,
  NegocioActual,
  PermitirEmpleados,
  PlantillaGuard,
  RequierePlantilla,
} from '../../nucleo/negocios/negocio-acceso.guard';
import type { DatosTurno } from '../../nucleo/turnos/turno.service';
import { AntecedenteService } from './antecedentes/antecedente.service';
import type { DatosAntecedente } from './antecedentes/antecedente.service';
import { PacienteService } from './pacientes/paciente.service';
import { TratamientoService } from './tratamientos/tratamiento.service';
import type { DatosTratamiento } from './tratamientos/tratamiento.service';

/** Módulo de odontología: solo negocios con esa plantilla (RF-85) y su panel (RF-55). */
@Controller('negocios/:negocioId/odontologia')
@UseGuards(CognitoAuthGuard, NegocioAccesoGuard, PlantillaGuard)
@RequierePlantilla(Plantilla.ODONTOLOGIA)
@PermitirEmpleados('tratamientos')
export class OdontologiaController {
  constructor(
    private readonly losPacientes: PacienteService,
    private readonly antecedentes: AntecedenteService,
    private readonly tratamientos: TratamientoService,
  ) {}

  @Get('pacientes')
  pacientes(@NegocioActual() negocio: Negocio) {
    return this.losPacientes.listar(negocio.id);
  }

  /** Ficha odontológica del paciente (CU 14, pasos 1 y 2). */
  @Get('pacientes/:clienteId')
  ficha(
    @NegocioActual() negocio: Negocio,
    @Param('clienteId', ParseUUIDPipe) clienteId: string,
  ) {
    return this.losPacientes.ficha(negocio.id, clienteId);
  }

  /** El paciente dio su consentimiento en persona. */
  @Post('pacientes/:clienteId/consentimiento')
  @HttpCode(200)
  registrarConsentimiento(
    @NegocioActual() negocio: Negocio,
    @Param('clienteId', ParseUUIDPipe) clienteId: string,
    @Identidad() identidad: IdentidadIAM,
    @Body() datos: { aceptado?: unknown } = {},
  ) {
    return this.losPacientes.registrarConsentimiento(
      negocio.id,
      clienteId,
      datos?.aceptado,
      identidad.idIAM,
    );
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

  @Get('tratamientos')
  listarTratamientos(@NegocioActual() negocio: Negocio) {
    return this.tratamientos.listar(negocio.id);
  }

  /** CU 14, paso 5 (RF-58). */
  @Post('pacientes/:clienteId/tratamientos')
  crearTratamiento(
    @NegocioActual() negocio: Negocio,
    @Param('clienteId', ParseUUIDPipe) clienteId: string,
    @Body() datos: DatosTratamiento = {},
  ) {
    return this.tratamientos.crear(negocio.id, clienteId, datos ?? {});
  }

  @Get('tratamientos/:tratamientoId')
  tratamiento(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
  ) {
    return this.tratamientos.obtener(negocio.id, tratamientoId);
  }

  @Patch('tratamientos/:tratamientoId')
  actualizarTratamiento(
    @NegocioActual() negocio: Negocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Body() datos: DatosTratamiento = {},
  ) {
    return this.tratamientos.actualizar(negocio.id, tratamientoId, datos ?? {});
  }

  /** Turnos del paciente para vincular (CU 14, paso 6). */
  @Get('tratamientos/:tratamientoId/turnos-disponibles')
  turnosDisponibles(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
  ) {
    return this.tratamientos.turnosDisponibles(
      negocio.id,
      tratamientoId,
      acceso,
    );
  }

  /** Vincula un turno existente (RF-59). */
  @Post('tratamientos/:tratamientoId/sesiones')
  @HttpCode(200)
  vincular(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Body() datos: { turnoId?: unknown } = {},
  ) {
    return this.tratamientos.vincular(
      negocio.id,
      tratamientoId,
      datos?.turnoId,
      acceso,
    );
  }

  /** Agenda un turno nuevo ya vinculado (RF-59). */
  @Post('tratamientos/:tratamientoId/turnos')
  agendar(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Body() datos: DatosTurno = {},
  ) {
    return this.tratamientos.agendar(
      negocio,
      tratamientoId,
      datos ?? {},
      acceso,
    );
  }

  @Delete('tratamientos/:tratamientoId/sesiones/:turnoId')
  desvincular(
    @NegocioActual() negocio: Negocio,
    @AccesoActual() acceso: AccesoNegocio,
    @Param('tratamientoId', ParseUUIDPipe) tratamientoId: string,
    @Param('turnoId', ParseUUIDPipe) turnoId: string,
  ) {
    return this.tratamientos.desvincular(
      negocio.id,
      tratamientoId,
      turnoId,
      acceso,
    );
  }
}
