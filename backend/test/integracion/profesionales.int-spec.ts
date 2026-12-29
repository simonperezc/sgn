import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Canal, EstadoTurno, Plantilla } from '../../src/nucleo/entities/enums';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const IAM_DUENA = 'aaaaaaaa-0000-4000-8000-000000000101';
const IAM_EVA = 'cccccccc-0000-4000-8000-000000000103';
const IAM_BRUNO = 'bbbbbbbb-0000-4000-8000-000000000102';
const HORARIO = { lunes: [{ inicio: '09:00', fin: '18:00' }] };

interface ProfesionalRespuesta {
  id: string;
  nombre: string;
  nombreVisible: string;
  esDueno: boolean;
  atiende: boolean;
  todosLosServicios: boolean;
  servicioIds: string[];
}

describe('Profesionales del negocio (CU 24, RF-101)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocioId: string;
  let empleadoId: string;
  let consulta: Servicio;
  let limpieza: Servicio;

  const como = (sub: string) => {
    const token = `Bearer ${firmarToken({ sub })}`;
    const api = () => request(app.getHttpServer());
    return {
      get: (ruta: string) => api().get(ruta).set('Authorization', token),
      post: (ruta: string, datos: object) =>
        api().post(ruta).set('Authorization', token).send(datos),
      patch: (ruta: string, datos: object) =>
        api().patch(ruta).set('Authorization', token).send(datos),
      delete: (ruta: string) => api().delete(ruta).set('Authorization', token),
    };
  };
  const ruta = (id = negocioId) => `/negocios/${id}/profesionales`;

  async function listar(servicioId?: string): Promise<ProfesionalRespuesta[]> {
    const respuesta = await como(IAM_DUENA)
      .get(servicioId ? `${ruta()}?servicioId=${servicioId}` : ruta())
      .expect(200);
    return respuesta.body as ProfesionalRespuesta[];
  }

  async function eva(): Promise<ProfesionalRespuesta> {
    return (await listar()).find((p) => p.nombre === 'Eva')!;
  }

  async function agregarAEva(): Promise<void> {
    const respuesta = await como(IAM_DUENA)
      .post(`/negocios/${negocioId}/empleados`, { correo: 'eva@correo.com' })
      .expect(201);
    empleadoId = (respuesta.body as { id: string }).id;
  }

  async function crearNegocio(sub: string): Promise<string> {
    const respuesta = await como(sub)
      .post('/negocios', {
        nombre: 'Consultorio',
        plantilla: Plantilla.ODONTOLOGIA,
        horarioDisponible: HORARIO,
      })
      .expect(201);
    return (respuesta.body as { id: string }).id;
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba({ duenoAtiende: false });
    await ds.getRepository(Usuario).save([
      { idIAM: IAM_DUENA, nombre: 'Florencia', correo: 'flor@ejemplo.com' },
      { idIAM: IAM_BRUNO, nombre: 'Bruno', correo: 'bruno@ejemplo.com' },
      { idIAM: IAM_EVA, nombre: 'Eva', correo: 'eva@correo.com' },
    ]);
    app = await crearAppDePrueba(ds);
  });

  // Cada prueba usa un negocio nuevo, creado por la API como en la app.
  beforeEach(async () => {
    negocioId = await crearNegocio(IAM_DUENA);
    [consulta, limpieza] = await ds.getRepository(Servicio).save([
      { nombre: 'Consulta', duracionMin: 30, negocioId },
      { nombre: 'Limpieza', duracionMin: 45, negocioId },
    ]);
    await agregarAEva();
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  it('CP-S6-54: un empleado nuevo queda marcado como "atiende turnos", con todos los servicios y el nombre de su cuenta', async () => {
    const [duena, empleada, ...resto] = await listar();

    expect(resto).toEqual([]);
    expect(duena).toMatchObject({
      nombreVisible: 'Florencia',
      esDueno: true,
      atiende: true,
    });
    expect(empleada).toEqual({
      id: empleada.id,
      nombre: 'Eva',
      nombreVisible: 'Eva',
      esDueno: false,
      atiende: true,
      todosLosServicios: true,
      servicioIds: [],
      horario: null,
    });
  });

  it('CP-S6-55 (configuración): al desmarcar "Atiende turnos" deja de figurar en los servicios y conserva su acceso', async () => {
    const { id } = await eva();

    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, { atiende: false })
      .expect(200);

    expect((await eva()).atiende).toBe(false);
    expect((await listar(consulta.id)).map((p) => p.nombre)).toEqual([
      'Florencia',
    ]);
    await como(IAM_EVA).get(`/negocios/${negocioId}`).expect(200);
  });

  it('CP-S6-56: limitado a un servicio, figura solo en el servicio elegido', async () => {
    const { id } = await eva();

    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, {
        todosLosServicios: false,
        servicioIds: [consulta.id],
      })
      .expect(200);

    expect((await listar(consulta.id)).map((p) => p.nombre)).toEqual([
      'Florencia',
      'Eva',
    ]);
    expect((await listar(limpieza.id)).map((p) => p.nombre)).toEqual([
      'Florencia',
    ]);
  });

  it('CP-S6-57: un servicio nuevo lo realiza quien hace todos y no quien está limitado', async () => {
    const { id } = await eva();
    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, {
        todosLosServicios: false,
        servicioIds: [consulta.id],
      })
      .expect(200);

    const nuevo = await como(IAM_DUENA)
      .post(`/negocios/${negocioId}/servicios`, {
        nombre: 'Ortodoncia',
        duracionMin: 60,
      })
      .expect(201);

    const quienes = await listar((nuevo.body as { id: string }).id);
    expect(quienes.map((p) => p.nombre)).toEqual(['Florencia']);
  });

  it('CP-S6-58: "algunos servicios" sin elegir ninguno indica el error y no guarda', async () => {
    const { id } = await eva();

    for (const servicioIds of [[], undefined]) {
      const respuesta = await como(IAM_DUENA)
        .patch(`${ruta()}/${id}`, {
          nombreVisible: 'Otro nombre',
          todosLosServicios: false,
          servicioIds,
        })
        .expect(400);
      expect(respuesta.body).toMatchObject({
        campos: [
          { campo: 'servicioIds', mensaje: 'Elegí al menos un servicio' },
        ],
      });
    }

    expect(await eva()).toMatchObject({
      nombreVisible: 'Eva',
      todosLosServicios: true,
    });
  });

  it('CP-S6-60 (profesionales): un empleado no puede consultar ni modificar profesionales', async () => {
    const { id } = await eva();

    await como(IAM_EVA).get(ruta()).expect(403);
    await como(IAM_EVA)
      .patch(`${ruta()}/${id}`, { nombreVisible: 'Dra. Eva' })
      .expect(403);

    expect((await eva()).nombreVisible).toBe('Eva');
  });

  it('CP-S6-61: la migración asigna los turnos existentes al dueño y deja sin marcar a los empleados', async () => {
    // Un turno de otra persona: al volver atrás se pierde quién atendía.
    const { id: evaId } = await eva();
    const cliente = await ds
      .getRepository(Cliente)
      .save({ nombre: 'Ana', telefono: '+59899123456', negocioId });
    const turno = await ds.getRepository(Turno).save({
      negocioId,
      clienteId: cliente.id,
      servicioId: consulta.id,
      profesionalId: evaId,
      fecha: '2027-03-01',
      horaInicio: '10:00',
      horaFin: '10:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
    });
    const existeTabla = async () =>
      (
        await ds.query<{ tabla: string | null }[]>(
          `SELECT to_regclass('profesional')::text AS tabla`,
        )
      )[0].tabla !== null;
    while (await existeTabla()) {
      await ds.undoLastMigration();
    }

    await ds.runMigrations();

    expect(
      (await listar()).map(({ nombre, esDueno, atiende }) => ({
        nombre,
        esDueno,
        atiende,
      })),
    ).toEqual([
      { nombre: 'Florencia', esDueno: true, atiende: true },
      { nombre: 'Eva', esDueno: false, atiende: false },
    ]);
    const migrado = await ds.getRepository(Turno).findOneOrFail({
      where: { id: turno.id },
      relations: { profesional: { usuario: true } },
    });
    expect(migrado.profesional.usuario.nombre).toBe('Florencia');
  });

  it('el dueño cambia el nombre visible sin tocar el de la cuenta', async () => {
    const { id } = await eva();

    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, { nombreVisible: '  Dra. Eva  ' })
      .expect(200);
    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, { nombreVisible: ' ' })
      .expect(400);

    expect(await eva()).toMatchObject({
      nombre: 'Eva',
      nombreVisible: 'Dra. Eva',
    });
  });

  it('la baja conserva el registro y, si vuelve, recupera su configuración', async () => {
    const { id } = await eva();
    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, {
        nombreVisible: 'Dra. Eva',
        todosLosServicios: false,
        servicioIds: [consulta.id],
      })
      .expect(200);

    await como(IAM_DUENA)
      .delete(`/negocios/${negocioId}/empleados/${empleadoId}`)
      .expect(204);

    expect((await listar()).map((p) => p.nombre)).toEqual(['Florencia']);
    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, { atiende: true })
      .expect(404);
    expect(await ds.getRepository(Profesional).findOneBy({ id })).toMatchObject(
      { atiende: false },
    );

    await agregarAEva();
    expect(await eva()).toMatchObject({
      id,
      nombreVisible: 'Dra. Eva',
      atiende: true,
      servicioIds: [consulta.id],
    });
  });

  it('no acepta servicios ni profesionales de otro negocio (RNF-7)', async () => {
    const { id } = await eva();
    const otroId = await crearNegocio(IAM_BRUNO);
    const ajeno = await ds
      .getRepository(Servicio)
      .save({ nombre: 'Ajeno', duracionMin: 30, negocioId: otroId });

    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, {
        todosLosServicios: false,
        servicioIds: [ajeno.id],
      })
      .expect(400);
    await como(IAM_DUENA).get(`${ruta()}?servicioId=${ajeno.id}`).expect(404);
    await como(IAM_BRUNO)
      .patch(`${ruta(otroId)}/${id}`, { atiende: false })
      .expect(404);

    expect(await eva()).toMatchObject({ atiende: true, servicioIds: [] });
  });

  it('si el alta del empleado se rechaza, no cambia su registro de profesional', async () => {
    const { id } = await eva();
    await como(IAM_DUENA)
      .patch(`${ruta()}/${id}`, { atiende: false })
      .expect(200);

    // Ya es empleada: el alta repetida no la vuelve a marcar.
    await como(IAM_DUENA)
      .post(`/negocios/${negocioId}/empleados`, { correo: 'eva@correo.com' })
      .expect(409);

    expect((await eva()).atiende).toBe(false);
    expect(await ds.getRepository(Empleado).countBy({ negocioId })).toBe(1);
  });
});
