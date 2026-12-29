import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { DataSource } from 'typeorm';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import { AusenciaProfesional } from '../../src/nucleo/entities/ausencia-profesional.entity';
import { CierreNegocio } from '../../src/nucleo/entities/cierre-negocio.entity';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { AntecedenteClinico } from '../../src/modulos/odontologia/entities/antecedente-clinico.entity';
import { PagoPresupuesto } from '../../src/modulos/odontologia/entities/pago-presupuesto.entity';
import { Presupuesto } from '../../src/modulos/odontologia/entities/presupuesto.entity';
import { SesionTratamiento } from '../../src/modulos/odontologia/entities/sesion-tratamiento.entity';
import { Tratamiento } from '../../src/modulos/odontologia/entities/tratamiento.entity';
import { DuenoAtiende } from '../utils/dueno-atiende';
import { ConversacionBot } from '../../src/nucleo/entities/conversacion-bot.entity';
import { MensajeTurno } from '../../src/nucleo/entities/mensaje-turno.entity';
import { Notificacion } from '../../src/nucleo/entities/notificacion.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { NegocioFoto } from '../../src/nucleo/entities/negocio-foto.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { MetaFinanciera } from '../../src/nucleo/entities/meta-financiera.entity';
import { MovimientoFinanciero } from '../../src/nucleo/entities/movimiento-financiero.entity';
import { PoliticaPrivacidad } from '../../src/consentimiento/entities/politica-privacidad.entity';
import { ConsentimientoInformado } from '../../src/consentimiento/entities/consentimiento-informado.entity';

// Lee backend/.env si existe, sin pisar variables ya definidas (como las del CI).
const envPath = join(__dirname, '../../.env');
if (existsSync(envPath)) {
  const variables = parseEnv(readFileSync(envPath, 'utf8'));
  for (const [clave, valor] of Object.entries(variables)) {
    process.env[clave] ??= valor;
  }
}

// Clave de cifrado de las notas (RNF-32): si no está definida, se genera una
// al azar para esta ejecución. Nunca se guarda una clave en el repositorio.
process.env.CLAVE_CIFRADO ??= randomBytes(32).toString('base64');

/**
 * Crea una conexión a la base de pruebas, la vacía y aplica las migraciones.
 * Solo acepta bases cuyo nombre termina en "_test", para no borrar nunca la de desarrollo.
 * Con `duenoAtiende`, los negocios y turnos guardados sin pasar por la API reciben
 * al dueño como profesional (RF-101); se apaga en las pruebas que verifican eso.
 */
export async function prepararBaseDePrueba({
  duenoAtiende = true,
} = {}): Promise<DataSource> {
  const database = process.env.DB_TEST_NAME ?? 'sgn_test';
  if (!database.endsWith('_test')) {
    throw new Error(`La base de pruebas debe terminar en "_test": ${database}`);
  }
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    entities: [
      Usuario,
      Negocio,
      Cliente,
      Empleado,
      Profesional,
      CierreNegocio,
      AusenciaProfesional,
      ConversacionBot,
      MensajeTurno,
      Notificacion,
      Servicio,
      Turno,
      NegocioFoto,
      Pago,
      MovimientoFinanciero,
      MetaFinanciera,
      PoliticaPrivacidad,
      ConsentimientoInformado,
      AntecedenteClinico,
      Tratamiento,
      SesionTratamiento,
      Presupuesto,
      PagoPresupuesto,
    ],
    subscribers: duenoAtiende ? [DuenoAtiende] : [],
    migrations: [join(__dirname, '../../src/migrations/*.ts')],
  });
  await dataSource.initialize();
  await dataSource.dropDatabase();
  await dataSource.runMigrations();
  return dataSource;
}
