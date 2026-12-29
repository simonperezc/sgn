import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Usuario } from './entities/usuario.entity';
import { Negocio } from './entities/negocio.entity';
import { Cliente } from './entities/cliente.entity';
import { Servicio } from './entities/servicio.entity';
import { Turno } from './entities/turno.entity';
import { NegocioFoto } from './entities/negocio-foto.entity';
import { Pago } from './entities/pago.entity';
import { MetaFinanciera } from './entities/meta-financiera.entity';
import { MovimientoFinanciero } from './entities/movimiento-financiero.entity';
import { Empleado } from './entities/empleado.entity';
import { AusenciaProfesional } from './entities/ausencia-profesional.entity';
import { CierreNegocio } from './entities/cierre-negocio.entity';
import { Profesional } from './entities/profesional.entity';
import { ConversacionBot } from './entities/conversacion-bot.entity';
import { MensajeTurno } from './entities/mensaje-turno.entity';
import { Notificacion } from './entities/notificacion.entity';
import { ClienteService } from './cliente.service';

/** Núcleo común: entidades base de las que dependen los módulos por rubro. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Usuario,
      Negocio,
      NegocioFoto,
      Cliente,
      Servicio,
      Turno,
      Pago,
      MovimientoFinanciero,
      MetaFinanciera,
      Empleado,
      Profesional,
      CierreNegocio,
      AusenciaProfesional,
      ConversacionBot,
      MensajeTurno,
      Notificacion,
    ]),
  ],
  providers: [ClienteService],
  exports: [TypeOrmModule, ClienteService],
})
export class NucleoModule {}
