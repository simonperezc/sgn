import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SesionTratamiento } from '../../src/modulos/odontologia/entities/sesion-tratamiento.entity';
import { Tratamiento } from '../../src/modulos/odontologia/entities/tratamiento.entity';
import {
  ahoraEnUruguay,
  aHora,
  aMinutos,
} from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import {
  Canal,
  EstadoTurno,
  Plantilla,
  ResultadoTurno,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { marcarComoProfesional } from '../../src/nucleo/profesionales/alta-profesional';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const FECHA = sumarDias(HOY, 7);
const AYER = sumarDias(HOY, -1);
const HORARIO = Object.fromEntries(
  [
    'lunes',
    'martes',
    'miercoles',
    'jueves',
    'viernes',
    'sabado',
    'domingo',
  ].map((dia) => [dia, [{ inicio: '09:00', fin: '12:00' }]]),
);
const DUENA = 'aaaaaaaa-0000-4000-8000-000000000701';
const OTRO = 'bbbbbbbb-0000-4000-8000-000000000702';
const EVA = 'cccccccc-0000-4000-8000-000000000703';

interface Vista {
  id: string;
  nombre: string;
  estado: string;
  avance: string;
  sesionesPorAgendar: number;
  sesiones: { turnoId: string; resultado: string | null }[];
}

describe('Tratamientos (CU 14, RF-58 a RF-60)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocio: Negocio;
  let ajeno: Negocio;
  let consulta: Servicio;
  let ana: Cliente;
  let bruno: Cliente;
  let usuarioEva: Usuario;

  function pedir(
    sub: string,
    metodo: 'get' | 'post' | 'patch' | 'delete',
    ruta: string,
    datos?: object,
    negocioId = negocio.id,
  ) {
    return request(app.getHttpServer())
      [metodo](`/negocios/${negocioId}/${ruta}`)
      .set('Authorization', `Bearer ${firmarToken({ sub })}`)
      .send(datos);
  }
  const enOdontologia = (
    metodo: 'get' | 'post' | 'patch' | 'delete',
    ruta: string,
    datos?: object,
    sub = DUENA,
  ) => pedir(sub, metodo, `odontologia/${ruta}`, datos);

  const crear = (nombre: unknown, sesionesPlanificadas: unknown = 4) =>
    enOdontologia('post', `pacientes/${ana.id}/tratamientos`, {
      nombre,
      sesionesPlanificadas,
    });
  async function crearOk(nombre = 'Ortodoncia', sesiones = 4): Promise<string> {
    const respuesta = await crear(nombre, sesiones).expect(201);
    return (respuesta.body as Vista).id;
  }
  async function ver(id: string): Promise<Vista> {
    const respuesta = await enOdontologia('get', `tratamientos/${id}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body as Vista;
  }
  const vincular = (id: string, turnoId: string, sub = DUENA) =>
    enOdontologia('post', `tratamientos/${id}/sesiones`, { turnoId }, sub);
  const agendar = (id: string, horaInicio = '10:00', sub = DUENA) =>
    enOdontologia(
      'post',
      `tratamientos/${id}/turnos`,
      { servicioId: consulta.id, fecha: FECHA, horaInicio },
      sub,
    );
  async function disponibles(id: string, sub = DUENA): Promise<string[]> {
    const respuesta = await enOdontologia(
      'get',
      `tratamientos/${id}/turnos-disponibles`,
      undefined,
      sub,
    );
    expect(respuesta.status).toBe(200);
    return (respuesta.body as { turnoId: string }[]).map((t) => t.turnoId);
  }

  const guardarTurno = (
    horaInicio: string,
    extra: Partial<Turno> = {},
  ): Promise<Turno> =>
    ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: ana.id,
      servicioId: consulta.id,
      fecha: FECHA,
      horaInicio,
      horaFin: aHora(aMinutos(horaInicio) + 30),
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      ...extra,
    } as Turno);
  const sesiones = () => ds.getRepository(SesionTratamiento).count();

  async function permitir(...paneles: string[]): Promise<void> {
    await ds
      .getRepository(Empleado)
      .update({ usuarioId: usuarioEva.id }, { paneles });
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    app = await crearAppDePrueba(ds);
  });

  beforeEach(async () => {
    await ds.query('TRUNCATE "usuario" CASCADE');
    const [duena, otro, eva] = await ds.getRepository(Usuario).save([
      { idIAM: DUENA, nombre: 'Florencia', correo: 'f@x.com' },
      { idIAM: OTRO, nombre: 'Otro', correo: 'o@x.com' },
      { idIAM: EVA, nombre: 'Eva', correo: 'eva@x.com' },
    ]);
    usuarioEva = eva;
    [negocio, ajeno] = await ds.getRepository(Negocio).save(
      [duena, otro].map((propietario) => ({
        nombre: 'Consultorio',
        plantilla: Plantilla.ODONTOLOGIA,
        horarioDisponible: HORARIO,
        propietarioId: propietario.id,
      })),
    );
    await ds
      .getRepository(Empleado)
      .save({ negocioId: negocio.id, usuarioId: eva.id, paneles: [] });
    consulta = await ds
      .getRepository(Servicio)
      .save({ nombre: 'Consulta', duracionMin: 30, negocioId: negocio.id });
    [ana, bruno] = await ds.getRepository(Cliente).save([
      { nombre: 'Ana', telefono: '+59899123456', negocioId: negocio.id },
      { nombre: 'Bruno', telefono: '+59899123457', negocioId: negocio.id },
    ]);
    await enOdontologia('post', `pacientes/${ana.id}/consentimiento`, {
      aceptado: true,
    }).expect(200);
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  it('CP-S6-10: crea «Ortodoncia» con 4 sesiones planificadas y ninguna realizada', async () => {
    const respuesta = await crear(' Ortodoncia ').expect(201);

    expect(respuesta.body).toMatchObject({
      nombre: 'Ortodoncia',
      estado: 'EN_CURSO',
      sesionesPlanificadas: 4,
      sesionesRealizadas: 0,
      avance: '0 de 4',
      paciente: { id: ana.id, nombre: 'Ana' },
      sesiones: [],
      sesionesPorAgendar: 4,
    });
  });

  it.each([
    ['CP-S6-11: sin nombre', '', 4, 'nombre'],
    [
      'sin una cantidad válida de sesiones',
      'Ortodoncia',
      0,
      'sesionesPlanificadas',
    ],
  ])('%s, indica el campo y no crea', async (_c, nombre, cantidad, campo) => {
    const respuesta = await crear(nombre, cantidad).expect(400);

    expect(respuesta.body).toMatchObject({ campos: [{ campo }] });
    expect(await ds.getRepository(Tratamiento).count()).toBe(0);
  });

  it('CP-S6-14: un paciente puede tener varios, cada uno con su avance', async () => {
    const ortodoncia = await crearOk();
    await crearOk('Endodoncia', 2);
    const turno = await guardarTurno('10:00', {
      fecha: AYER,
      resultado: ResultadoTurno.REALIZADO,
    });
    await vincular(ortodoncia, turno.id).expect(200);

    const respuesta = await enOdontologia('get', `pacientes/${ana.id}`);
    expect(respuesta.body).toMatchObject({
      tratamientos: [
        { nombre: 'Endodoncia', avance: '0 de 2' },
        { nombre: 'Ortodoncia', avance: 'sesión 1 de 4' },
      ],
    });
  });

  it('CP-S6-15: vincula un turno existente del paciente y figura entre sus sesiones', async () => {
    const id = await crearOk();
    const turno = await guardarTurno('10:00');
    await guardarTurno('11:00', { clienteId: bruno.id });
    await guardarTurno('11:30', { estado: EstadoTurno.CANCELADO });
    expect(await disponibles(id)).toEqual([turno.id]);

    await vincular(id, turno.id).expect(200);

    expect((await ver(id)).sesiones).toMatchObject([
      { turnoId: turno.id, fecha: FECHA, horaInicio: '10:00' },
    ]);
    expect(await disponibles(id)).toEqual([]);
  });

  it('CP-S6-16: agenda un turno nuevo con las reglas de la agenda y queda vinculado', async () => {
    const id = await crearOk();

    const respuesta = await agendar(id).expect(201);

    const turno = respuesta.body as { id: string };
    expect(respuesta.body).toMatchObject({
      cliente: { id: ana.id },
      fecha: FECHA,
      horaInicio: '10:00',
    });
    expect((await ver(id)).sesiones).toMatchObject([{ turnoId: turno.id }]);

    // Ocupado y fuera del horario: no crea ni vincula.
    const ocupado = await agendar(id).expect(409);
    expect(ocupado.body).toMatchObject({ motivo: 'OCUPADO' });
    await agendar(id, '20:00').expect(409);
    expect(await ds.getRepository(Turno).count()).toBe(1);
    expect(await sesiones()).toBe(1);
  });

  it('CP-S6-17: un turno de «Ortodoncia» no se vincula a «Endodoncia»', async () => {
    const ortodoncia = await crearOk();
    const endodoncia = await crearOk('Endodoncia');
    const turno = await guardarTurno('10:00');
    await vincular(ortodoncia, turno.id).expect(200);

    const respuesta = await vincular(endodoncia, turno.id).expect(409);

    expect(respuesta.body).toMatchObject({
      message: 'El turno ya está vinculado al tratamiento «Ortodoncia»',
    });
    expect((await ver(endodoncia)).sesiones).toEqual([]);
  });

  it('dos vinculaciones simultáneas del mismo turno: una sola queda', async () => {
    const ids = [await crearOk(), await crearOk('Endodoncia')];
    const turno = await guardarTurno('10:00');

    const estados = await Promise.all(
      ids.map(async (id) => (await vincular(id, turno.id)).status),
    );

    expect(estados.sort()).toEqual([200, 409]);
    expect(await sesiones()).toBe(1);
  });

  it('CP-S6-18: rechaza el turno de otro cliente', async () => {
    const id = await crearOk();
    const turno = await guardarTurno('10:00', { clienteId: bruno.id });

    const respuesta = await vincular(id, turno.id).expect(409);

    expect(respuesta.body).toMatchObject({
      message: 'El turno no pertenece al paciente del tratamiento',
    });
    expect(await sesiones()).toBe(0);
  });

  it('CP-S6-19: rechaza el turno de otro negocio', async () => {
    const id = await crearOk();
    const cliente = await ds.getRepository(Cliente).save({
      nombre: 'Ana',
      telefono: '+59899123456',
      negocioId: ajeno.id,
    });
    const servicio = await ds
      .getRepository(Servicio)
      .save({ nombre: 'Consulta', duracionMin: 30, negocioId: ajeno.id });
    const turno = await guardarTurno('10:00', {
      negocioId: ajeno.id,
      clienteId: cliente.id,
      servicioId: servicio.id,
    });

    await vincular(id, turno.id).expect(404);
    expect(await sesiones()).toBe(0);
  });

  it('CP-S6-20: el usuario de otro negocio no ve ni cambia el tratamiento', async () => {
    const id = await crearOk();
    const ruta = `odontologia/tratamientos/${id}`;

    await pedir(OTRO, 'get', ruta).expect(403);
    await pedir(OTRO, 'get', ruta, undefined, ajeno.id).expect(404);
    await pedir(OTRO, 'patch', ruta, { cancelado: true }, ajeno.id).expect(404);
    const lista = await pedir(
      OTRO,
      'get',
      'odontologia/tratamientos',
      undefined,
      ajeno.id,
    ).expect(200);
    expect(lista.body).toEqual([]);
    expect((await ver(id)).estado).toBe('EN_CURSO');
  });

  it('CP-S6-25 (servidor): al cerrar el turno como realizado, el avance se actualiza', async () => {
    const id = await crearOk();
    const turno = await guardarTurno('10:00', { fecha: AYER });
    await vincular(id, turno.id).expect(200);
    expect((await ver(id)).avance).toBe('0 de 4');

    await pedir(DUENA, 'post', `turnos/${turno.id}/cierre`, {
      resultado: ResultadoTurno.REALIZADO,
    }).expect(200);

    expect(await ver(id)).toMatchObject({
      avance: 'sesión 1 de 4',
      sesiones: [{ resultado: ResultadoTurno.REALIZADO }],
    });
  });

  it('con todas las sesiones realizadas figura como finalizado', async () => {
    const id = await crearOk('Limpieza', 1);
    const turno = await guardarTurno('10:00', {
      fecha: AYER,
      resultado: ResultadoTurno.REALIZADO,
    });
    await vincular(id, turno.id).expect(200);

    const respuesta = await enOdontologia('get', 'tratamientos').expect(200);
    expect(respuesta.body).toMatchObject([{ id, estado: 'FINALIZADO' }]);
  });

  it('no supera las sesiones planificadas; un "no asistió" o un cancelado dejan lugar a otra', async () => {
    const id = await crearOk('Limpieza', 1);
    const primero = await guardarTurno('09:00');
    await vincular(id, primero.id).expect(200);

    await agendar(id).expect(409);
    expect(await ds.getRepository(Turno).count()).toBe(1);

    await ds
      .getRepository(Turno)
      .update(primero.id, { resultado: ResultadoTurno.NO_ASISTIO });
    expect((await ver(id)).sesionesPorAgendar).toBe(1);
    await agendar(id).expect(201);

    const menos = await enOdontologia('patch', `tratamientos/${id}`, {
      sesionesPlanificadas: 2,
    }).expect(200);
    expect(menos.body).toMatchObject({ sesionesPorAgendar: 1 });
    await agendar(id, '11:00').expect(201);
    await enOdontologia('patch', `tratamientos/${id}`, {
      sesionesPlanificadas: 1,
    }).expect(400);
  });

  it('un tratamiento cancelado no recibe turnos y se puede retomar', async () => {
    const id = await crearOk();
    const cambiar = (cancelado: boolean) =>
      enOdontologia('patch', `tratamientos/${id}`, { cancelado }).expect(200);

    expect((await cambiar(true)).body).toMatchObject({ estado: 'CANCELADO' });
    await agendar(id).expect(409);
    expect(await ds.getRepository(Turno).count()).toBe(0);

    expect((await cambiar(false)).body).toMatchObject({ estado: 'EN_CURSO' });
    await agendar(id).expect(201);
  });

  it('desvincula un turno sin cambiarlo', async () => {
    const id = await crearOk();
    const turno = await guardarTurno('10:00');
    await vincular(id, turno.id).expect(200);

    await enOdontologia(
      'delete',
      `tratamientos/${id}/sesiones/${turno.id}`,
    ).expect(200);

    expect((await ver(id)).sesiones).toEqual([]);
    expect(await disponibles(id)).toEqual([turno.id]);
  });

  it('un empleado necesita el panel, el de agenda para dar turnos y solo usa los de su agenda', async () => {
    const id = await crearOk();
    const deFlor = await guardarTurno('10:00');
    await permitir('agenda');
    await enOdontologia('get', `tratamientos/${id}`, undefined, EVA).expect(
      403,
    );

    await permitir('tratamientos');
    await agendar(id, '11:00', EVA).expect(403);
    expect(await disponibles(id, EVA)).toEqual([deFlor.id]);

    // Si atiende turnos, solo su agenda (RF-105).
    await marcarComoProfesional(ds.manager, negocio.id, usuarioEva);
    await permitir('tratamientos', 'agenda');
    expect(await disponibles(id, EVA)).toEqual([]);
    await vincular(id, deFlor.id, EVA).expect(404);
    const respuesta = await agendar(id, '10:00', EVA).expect(201);
    const eva = await ds
      .getRepository(Profesional)
      .findOneByOrFail({ usuarioId: usuarioEva.id });
    expect(respuesta.body).toMatchObject({ profesional: { id: eva.id } });
  });

  it('CP-S6-50 (antecedentes y tratamientos): con la plantilla Nutrición el módulo está bloqueado', async () => {
    await ds
      .getRepository(Negocio)
      .update(negocio.id, { plantilla: Plantilla.NUTRICION });

    await enOdontologia('get', 'pacientes').expect(403);
    await enOdontologia('get', `pacientes/${ana.id}`).expect(403);
    await enOdontologia('get', 'tratamientos').expect(403);
    await crear('Ortodoncia').expect(403);
  });
});
