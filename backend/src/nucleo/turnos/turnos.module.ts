import { Module } from '@nestjs/common';
import { NegociosModule } from '../negocios/negocios.module';
import { CierreService } from './cierre.service';
import { TurnoController } from './turno.controller';
import { TurnosAResolverService } from './turnos-a-resolver.service';
import { TurnoService } from './turno.service';

/** Agenda manual (CU 5 y 6), cierre de turnos y cobro (CU 22). */
@Module({
  imports: [NegociosModule],
  controllers: [TurnoController],
  providers: [TurnoService, CierreService, TurnosAResolverService],
  exports: [TurnoService],
})
export class TurnosModule {}
