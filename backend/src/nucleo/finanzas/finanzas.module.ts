import { Module } from '@nestjs/common';
import { NegociosModule } from '../negocios/negocios.module';
import { FinanzasController } from './finanzas.controller';
import { FinanzasService } from './finanzas.service';

/** Panel de finanzas: ingresos, gastos, metas y estadísticas (CU 12). */
@Module({
  imports: [NegociosModule],
  controllers: [FinanzasController],
  providers: [FinanzasService],
})
export class FinanzasModule {}
