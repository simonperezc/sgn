import { Module } from '@nestjs/common';
import { NegociosModule } from '../negocios/negocios.module';
import { BloqueoController } from './bloqueo.controller';
import { BloqueoService } from './bloqueo.service';

/** Cierres del negocio y ausencias de profesionales (CU 25). */
@Module({
  imports: [NegociosModule],
  controllers: [BloqueoController],
  providers: [BloqueoService],
})
export class BloqueosModule {}
