import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NucleoModule } from './nucleo/nucleo.module';
import { AuthModule } from './auth/auth.module';
import { ConsentimientoModule } from './consentimiento/consentimiento.module';
import { SaludModule } from './salud/salud.module';
import { NegociosModule } from './nucleo/negocios/negocios.module';
import { ServiciosModule } from './nucleo/servicios/servicios.module';
import { TurnosModule } from './nucleo/turnos/turnos.module';
import { ClientesModule } from './nucleo/clientes/clientes.module';
import { ReservasModule } from './nucleo/reservas/reservas.module';
import { FinanzasModule } from './nucleo/finanzas/finanzas.module';
import { EmpleadosModule } from './nucleo/empleados/empleados.module';
import { BloqueosModule } from './nucleo/bloqueos/bloqueos.module';
import { ProfesionalesModule } from './nucleo/profesionales/profesionales.module';
import { MensajeriaModule } from './nucleo/mensajeria/mensajeria.module';
import { NotificacionesModule } from './nucleo/notificaciones/notificaciones.module';
import { OdontologiaModule } from './modulos/odontologia/odontologia.module';
import { claveCifrado } from './config/cifrado';
import { opcionesSsl } from './config/ssl';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        // Sin una clave válida no arranca: las notas no se podrían guardar ni leer (RNF-32).
        claveCifrado(config.get<string>('CLAVE_CIFRADO'));
        return {
          type: 'postgres',
          host: config.getOrThrow<string>('DB_HOST'),
          port: Number(config.getOrThrow<string>('DB_PORT')),
          database: config.getOrThrow<string>('DB_NAME'),
          username: config.getOrThrow<string>('DB_USER'),
          password: config.getOrThrow<string>('DB_PASSWORD'),
          ssl: opcionesSsl(config.get<string>('DB_SSL')),
          autoLoadEntities: true,
          synchronize: false,
          migrations: [__dirname + '/migrations/*.js'],
          migrationsRun: config.get<string>('DB_MIGRATIONS_RUN') === 'true',
        };
      },
    }),
    NucleoModule,
    ConsentimientoModule,
    AuthModule,
    NegociosModule,
    ServiciosModule,
    TurnosModule,
    ClientesModule,
    ReservasModule,
    FinanzasModule,
    EmpleadosModule,
    ProfesionalesModule,
    BloqueosModule,
    MensajeriaModule,
    NotificacionesModule,
    OdontologiaModule,
    SaludModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
