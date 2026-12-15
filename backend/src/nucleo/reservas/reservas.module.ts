import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ConsentimientoModule } from '../../consentimiento/consentimiento.module';
import { NucleoModule } from '../nucleo.module';
import { PagosModule } from '../pagos/pagos.module';
import { LimitePeticionesGuard, OPCIONES_LIMITE } from './limite-peticiones';
import { ReservaPublicaController } from './reserva-publica.controller';
import { ReservaPublicaService } from './reserva-publica.service';

/** Reserva vía formulario web (CU 7), pública y con límite de pedidos. */
@Module({
  imports: [
    NucleoModule,
    ConsentimientoModule,
    PagosModule,
    ThrottlerModule.forRoot(OPCIONES_LIMITE),
  ],
  controllers: [ReservaPublicaController],
  providers: [ReservaPublicaService, LimitePeticionesGuard],
  exports: [ReservaPublicaService],
})
export class ReservasModule {}
