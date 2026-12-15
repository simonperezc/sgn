import { Module } from '@nestjs/common';
import { NegociosModule } from '../negocios/negocios.module';
import { NotificacionController } from './notificacion.controller';
import { NotificacionService } from './notificacion.service';

@Module({
  imports: [NegociosModule],
  controllers: [NotificacionController],
  providers: [NotificacionService],
})
export class NotificacionesModule {}
