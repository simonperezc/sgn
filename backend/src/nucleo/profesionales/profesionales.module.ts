import { Module } from '@nestjs/common';
import { NegociosModule } from '../negocios/negocios.module';
import { ProfesionalController } from './profesional.controller';
import { ProfesionalService } from './profesional.service';

/** Profesionales del negocio y los servicios que realizan (CU 24). */
@Module({
  imports: [NegociosModule],
  controllers: [ProfesionalController],
  providers: [ProfesionalService],
})
export class ProfesionalesModule {}
