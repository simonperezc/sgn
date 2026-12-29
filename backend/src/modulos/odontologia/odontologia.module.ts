import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NegociosModule } from '../../nucleo/negocios/negocios.module';
import { TurnosModule } from '../../nucleo/turnos/turnos.module';
import { ConsentimientoModule } from '../../consentimiento/consentimiento.module';
import { AntecedenteService } from './antecedentes/antecedente.service';
import { AntecedenteClinico } from './entities/antecedente-clinico.entity';
import { PagoPresupuesto } from './entities/pago-presupuesto.entity';
import { Presupuesto } from './entities/presupuesto.entity';
import { PresupuestoController } from './presupuestos/presupuesto.controller';
import { PresupuestoService } from './presupuestos/presupuesto.service';
import { SesionTratamiento } from './entities/sesion-tratamiento.entity';
import { Tratamiento } from './entities/tratamiento.entity';
import { PacienteService } from './pacientes/paciente.service';
import { TratamientoService } from './tratamientos/tratamiento.service';
import { OdontologiaController } from './odontologia.controller';

@Module({
  imports: [
    NegociosModule,
    TurnosModule,
    ConsentimientoModule,
    TypeOrmModule.forFeature([
      AntecedenteClinico,
      Tratamiento,
      SesionTratamiento,
      Presupuesto,
      PagoPresupuesto,
    ]),
  ],
  controllers: [OdontologiaController, PresupuestoController],
  providers: [
    AntecedenteService,
    TratamientoService,
    PacienteService,
    PresupuestoService,
  ],
})
export class OdontologiaModule {}
