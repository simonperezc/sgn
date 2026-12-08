import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import {
  Canal,
  EstadoTurno,
  Plantilla,
  ResultadoTurno,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { CifrarNotas1795400000000 } from '../../src/migrations/1795400000000-CifrarNotas';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const AYER = sumarDias(HOY, -1);
const MANANA = sumarDias(HOY, 1);
const IAM = 'aaaaaaaa-0000-4000-8000-0000000000e1';
const NOTA_CIERRE = 'Caries en pieza 16, se indicó tratamiento';
const NOTA_CLIENTE = 'Tengo sensibilidad en las muelas';
const NOTAS_FICHA = 'Alérgica a la penicilina';

describe('Cifrado de las notas a nivel de aplicación (RNF-32)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocio: Negocio;
  let servicio: Servicio;
  let ana: Cliente;

  const api = () => request(app.getHttpServer());
  const auth = () => `Bearer ${firmarToken({ sub: IAM })}`;

  /** Lee el valor tal como quedó guardado en PostgreSQL, sin la aplicación. */
  async function valorGuardado(
    tabla: 'turno' | 'cliente',
    columna: string,
    id: string,
  ): Promise<string | null> {
    const [fila] = await ds.query<{ valor: string | null }[]>(
      `SELECT "${columna}" AS "valor" FROM "${tabla}" WHERE "id" = $1`,
      [id],
    );
    return fila.valor;
  }

  function guardarTurno(datos: Partial<Turno> = {}) {
    return ds.getRepository(Turno).save({
      fecha: AYER,
      horaInicio: '10:00',
      horaFin: '10:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      negocioId: negocio.id,
      clienteId: ana.id,
      servicioId: servicio.id,
      ...datos,
    });
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const duena = await ds
      .getRepository(Usuario)
      .save({ idIAM: IAM, nombre: 'Dueña', correo: 'duena@ejemplo.com' });
    negocio = await ds.getRepository(Negocio).save({
      nombre: 'Consultorio',
      plantilla: Plantilla.ODONTOLOGIA,
      propietarioId: duena.id,
    });
    servicio = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 30,
      negocioId: negocio.id,
    });
    ana = await ds.getRepository(Cliente).save({
      nombre: 'Ana',
      telefono: '+59899123456',
      negocioId: negocio.id,
    });
    app = await crearAppDePrueba(ds);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  it('CP-S4-73: la nota de cierre se almacena cifrada y no se lee en texto plano', async () => {
    const turno = await guardarTurno();

    await api()
      .post(`/negocios/${negocio.id}/turnos/${turno.id}/cierre`)
      .set('Authorization', auth())
      .send({ resultado: ResultadoTurno.REALIZADO, nota: NOTA_CIERRE })
      .expect(200);

    const guardado = await valorGuardado('turno', 'nota_cierre', turno.id);
    expect(guardado).toMatch(/^v1:/);
    expect(guardado).not.toContain('Caries');
    // Quien tiene acceso al negocio la sigue leyendo en el historial (CU 22).
    const ficha = await api()
      .get(`/negocios/${negocio.id}/clientes/${ana.id}`)
      .set('Authorization', auth())
      .expect(200);
    expect(
      (ficha.body as { historial: { notaCierre: string }[] }).historial,
    ).toEqual([expect.objectContaining({ notaCierre: NOTA_CIERRE })]);
  });

  it('la nota del cliente en el turno y las notas de la ficha también se guardan cifradas', async () => {
    const turno = await guardarTurno({ fecha: MANANA });

    await api()
      .patch(`/negocios/${negocio.id}/turnos/${turno.id}`)
      .set('Authorization', auth())
      .send({ notaCliente: NOTA_CLIENTE })
      .expect(200);
    await api()
      .patch(`/negocios/${negocio.id}/clientes/${ana.id}`)
      .set('Authorization', auth())
      .send({ notas: NOTAS_FICHA })
      .expect(200);

    const notaCliente = await valorGuardado('turno', 'nota_cliente', turno.id);
    const notasFicha = await valorGuardado('cliente', 'notas', ana.id);
    expect(notaCliente).toMatch(/^v1:/);
    expect(notaCliente).not.toContain('sensibilidad');
    expect(notasFicha).toMatch(/^v1:/);
    expect(notasFicha).not.toContain('penicilina');

    const ficha = await api()
      .get(`/negocios/${negocio.id}/clientes/${ana.id}`)
      .set('Authorization', auth())
      .expect(200);
    expect(ficha.body).toMatchObject({ notas: NOTAS_FICHA });
    const agenda = await api()
      .get(`/negocios/${negocio.id}/turnos?fecha=${MANANA}`)
      .set('Authorization', auth())
      .expect(200);
    expect(agenda.body).toEqual([
      expect.objectContaining({ id: turno.id, notaCliente: NOTA_CLIENTE }),
    ]);
  });

  it('la migración cifra las notas guardadas antes en texto plano, sin volver a cifrar las ya cifradas', async () => {
    const turno = await guardarTurno();
    await ds.query(
      `UPDATE "turno" SET "nota_cierre" = $1, "nota_cliente" = $2 WHERE "id" = $3`,
      ['Nota vieja de cierre', 'Nota vieja del cliente', turno.id],
    );
    await ds.query(`UPDATE "cliente" SET "notas" = $1 WHERE "id" = $2`, [
      'Nota vieja de la ficha',
      ana.id,
    ]);
    const migracion = new CifrarNotas1795400000000();
    const runner = ds.createQueryRunner();

    try {
      await migracion.up(runner);
      const primeraVez = await valorGuardado('turno', 'nota_cierre', turno.id);
      await migracion.up(runner);

      expect(primeraVez).toMatch(/^v1:/);
      expect(await valorGuardado('turno', 'nota_cierre', turno.id)).toBe(
        primeraVez,
      );
      expect(await valorGuardado('turno', 'nota_cliente', turno.id)).toMatch(
        /^v1:/,
      );
      expect(await valorGuardado('cliente', 'notas', ana.id)).toMatch(/^v1:/);
      const leido = await ds
        .getRepository(Turno)
        .findOneByOrFail({ id: turno.id });
      expect(leido).toMatchObject({
        notaCierre: 'Nota vieja de cierre',
        notaCliente: 'Nota vieja del cliente',
      });

      // Revertir la migración deja las notas otra vez en texto plano.
      await migracion.down(runner);
      expect(await valorGuardado('turno', 'nota_cierre', turno.id)).toBe(
        'Nota vieja de cierre',
      );
      expect(await valorGuardado('cliente', 'notas', ana.id)).toBe(
        'Nota vieja de la ficha',
      );
    } finally {
      await runner.release();
    }
  });
});
