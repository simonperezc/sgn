import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule, ThrottlerModuleOptions } from '@nestjs/throttler';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CognitoAuthGuard } from '../../src/auth/cognito-auth.guard';
import { ConsentimientoService } from '../../src/consentimiento/consentimiento.service';
import { ConsentimientoInformado } from '../../src/consentimiento/entities/consentimiento-informado.entity';
import { PoliticaPrivacidad } from '../../src/consentimiento/entities/politica-privacidad.entity';
import { COGNITO_VERIFIER, RELOJ } from '../../src/auth/cognito.constants';
import { AntecedenteService } from '../../src/modulos/odontologia/antecedentes/antecedente.service';
import { PresupuestoController } from '../../src/modulos/odontologia/presupuestos/presupuesto.controller';
import { PresupuestoService } from '../../src/modulos/odontologia/presupuestos/presupuesto.service';
import { PacienteService } from '../../src/modulos/odontologia/pacientes/paciente.service';
import { TratamientoService } from '../../src/modulos/odontologia/tratamientos/tratamiento.service';
import { OdontologiaController } from '../../src/modulos/odontologia/odontologia.controller';
import { ClienteController } from '../../src/nucleo/clientes/cliente.controller';
import { ClienteService } from '../../src/nucleo/cliente.service';
import { FichaClienteService } from '../../src/nucleo/clientes/ficha-cliente.service';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { EmpleadoController } from '../../src/nucleo/empleados/empleado.controller';
import { EmpleadoService } from '../../src/nucleo/empleados/empleado.service';
import { BloqueoController } from '../../src/nucleo/bloqueos/bloqueo.controller';
import { BloqueoService } from '../../src/nucleo/bloqueos/bloqueo.service';
import { TurnosAResolverService } from '../../src/nucleo/turnos/turnos-a-resolver.service';
import { ProfesionalController } from '../../src/nucleo/profesionales/profesional.controller';
import { ProfesionalService } from '../../src/nucleo/profesionales/profesional.service';
import { TurnoController } from '../../src/nucleo/turnos/turno.controller';
import { FinanzasController } from '../../src/nucleo/finanzas/finanzas.controller';
import { FinanzasService } from '../../src/nucleo/finanzas/finanzas.service';
import { CierreService } from '../../src/nucleo/turnos/cierre.service';
import { TurnoService } from '../../src/nucleo/turnos/turno.service';
import { NegocioFoto } from '../../src/nucleo/entities/negocio-foto.entity';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import {
  NegocioAccesoGuard,
  PlantillaGuard,
} from '../../src/nucleo/negocios/negocio-acceso.guard';
import { NegocioController } from '../../src/nucleo/negocios/negocio.controller';
import { NegocioService } from '../../src/nucleo/negocios/negocio.service';
import { ServicioController } from '../../src/nucleo/servicios/servicio.controller';
import { ServicioService } from '../../src/nucleo/servicios/servicio.service';
import {
  LimitePeticionesGuard,
  OPCIONES_LIMITE,
} from '../../src/nucleo/reservas/limite-peticiones';
import { ReservaPublicaController } from '../../src/nucleo/reservas/reserva-publica.controller';
import { ReservaPublicaService } from '../../src/nucleo/reservas/reserva-publica.service';
import {
  MERCADO_PAGO,
  type MercadoPagoCliente,
} from '../../src/nucleo/pagos/mercado-pago.cliente';
import { PagosService } from '../../src/nucleo/pagos/pagos.service';
import { WebhookMercadoPagoController } from '../../src/nucleo/pagos/webhook-mercado-pago.controller';
import { MercadoPagoFalso, SECRETO_WEBHOOK } from '../utils/mercado-pago-falso';
import { CanalFalso, SECRETO_TELEGRAM } from '../utils/canal-falso';
import { BotService } from '../../src/nucleo/mensajeria/bot/bot.service';
import {
  CANAL_MENSAJERIA,
  type CanalMensajeria,
} from '../../src/nucleo/mensajeria/canal-mensajeria';
import { WebhookTelegramController } from '../../src/nucleo/mensajeria/telegram/webhook-telegram.controller';
import { RecordatoriosService } from '../../src/nucleo/mensajeria/recordatorios/recordatorios.service';
import { AvisosClienteService } from '../../src/nucleo/mensajeria/avisos/avisos-cliente.service';
import { NotificacionController } from '../../src/nucleo/notificaciones/notificacion.controller';
import { NotificacionService } from '../../src/nucleo/notificaciones/notificacion.service';
import { crearVerificadorDePrueba } from '../utils/tokens-cognito';

/**
 * App real sobre la base de pruebas; solo cambia el verificador de Cognito.
 * El límite de pedidos se puede desactivar en suites que hacen muchos pedidos.
 */
export async function crearAppDePrueba(
  ds: DataSource,
  opcionesLimite: ThrottlerModuleOptions = OPCIONES_LIMITE,
  mercadoPago: MercadoPagoCliente = new MercadoPagoFalso(),
  canal: CanalMensajeria = new CanalFalso(),
): Promise<INestApplication<App>> {
  const modulo = await Test.createTestingModule({
    imports: [
      ThrottlerModule.forRoot(opcionesLimite),
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [
          () => ({
            MP_WEBHOOK_SECRET: SECRETO_WEBHOOK,
            TELEGRAM_WEBHOOK_SECRET: SECRETO_TELEGRAM,
            FRONTEND_URL: 'https://sgn.ejemplo.uy',
          }),
        ],
      }),
    ],
    controllers: [
      NegocioController,
      ServicioController,
      TurnoController,
      ClienteController,
      OdontologiaController,
      PresupuestoController,
      ReservaPublicaController,
      WebhookMercadoPagoController,
      FinanzasController,
      EmpleadoController,
      ProfesionalController,
      BloqueoController,
      WebhookTelegramController,
      NotificacionController,
    ],
    providers: [
      NegocioService,
      ServicioService,
      TurnoService,
      CierreService,
      FinanzasService,
      EmpleadoService,
      ProfesionalService,
      BloqueoService,
      TurnosAResolverService,
      ClienteService,
      FichaClienteService,
      AntecedenteService,
      TratamientoService,
      PacienteService,
      PresupuestoService,
      ReservaPublicaService,
      PagosService,
      { provide: MERCADO_PAGO, useValue: mercadoPago },
      { provide: CANAL_MENSAJERIA, useValue: canal },
      BotService,
      RecordatoriosService,
      AvisosClienteService,
      NotificacionService,
      ConsentimientoService,
      LimitePeticionesGuard,
      NegocioAccesoGuard,
      PlantillaGuard,
      CognitoAuthGuard,
      { provide: COGNITO_VERIFIER, useValue: crearVerificadorDePrueba() },
      { provide: RELOJ, useValue: () => Date.now() },
      { provide: getDataSourceToken(), useValue: ds },
      ...[
        Negocio,
        NegocioFoto,
        Usuario,
        Cliente,
        Empleado,
        Profesional,
        PoliticaPrivacidad,
        ConsentimientoInformado,
      ].map((entidad) => ({
        provide: getRepositoryToken(entidad),
        useValue: ds.getRepository(entidad),
      })),
    ],
  }).compile();
  const app = modulo.createNestApplication<INestApplication<App>>();
  await app.init();
  return app;
}
