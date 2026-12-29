import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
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
  TipoNotificacion,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Notificacion } from '../../src/nucleo/entities/notificacion.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { marcarComoProfesional } from '../../src/nucleo/profesionales/alta-profesional';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { profesionalDelDueno } from '../utils/dueno-atiende';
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
const DUENA = 'aaaaaaaa-0000-4000-8000-000000000301';
const EVA = 'cccccccc-0000-4000-8000-000000000303';

describe('Agenda por profesional (RF-105)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocio: Negocio;
  let consulta: Servicio;
  let cliente: Cliente;
  let flor: Profesional;
  let eva: Profesional;

  function pedir(
    sub: string,
    metodo: 'get' | 'post' | 'patch',
    ruta: string,
    datos?: object,
  ) {
    return request(app.getHttpServer())
      [metodo](`/negocios/${negocio.id}/${ruta}`)
      .set('Authorization', `Bearer ${firmarToken({ sub })}`)
      .send(datos);
  }

  async function agenda(sub: string, filtro = ''): Promise<string[]> {
    const respuesta = await pedir(
      sub,
      'get',
      `turnos?fecha=${FECHA}${filtro}`,
    ).expect(200);
    return (respuesta.body as { id: string }[]).map((turno) => turno.id);
  }

  const crear = (sub: string, datos: object = {}) =>
    pedir(sub, 'post', 'turnos', {
      clienteId: cliente.id,
      servicioId: consulta.id,
      fecha: FECHA,
      horaInicio: '10:00',
      ...datos,
    });

  function guardarTurno(
    profesional: Profesional,
    hora: string,
    fecha = FECHA,
  ): Promise<Turno> {
    return ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
      profesionalId: profesional.id,
      fecha,
      horaInicio: hora,
      horaFin: aHora(aMinutos(hora) + 30),
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
    });
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    app = await crearAppDePrueba(ds);
  });

  /** Florencia (dueña) y Eva (empleada con agenda) atienden turnos. */
  beforeEach(async () => {
    await ds.query('TRUNCATE "usuario" CASCADE');
    const [duena, empleada] = await ds.getRepository(Usuario).save([
      { idIAM: DUENA, nombre: 'Florencia', correo: 'f@x.com' },
      { idIAM: EVA, nombre: 'Eva', correo: 'eva@x.com' },
    ]);
    negocio = await ds.getRepository(Negocio).save({
      nombre: 'Consultorio',
      plantilla: Plantilla.ODONTOLOGIA,
      horarioDisponible: HORARIO,
      propietarioId: duena.id,
    });
    await ds
      .getRepository(Empleado)
      .save({ negocioId: negocio.id, usuarioId: empleada.id });
    await marcarComoProfesional(ds.manager, negocio.id, empleada);
    flor = await profesionalDelDueno(ds.manager, negocio.id);
    eva = await ds.getRepository(Profesional).findOneByOrFail({
      negocioId: negocio.id,
      usuarioId: empleada.id,
    });
    consulta = await ds
      .getRepository(Servicio)
      .save({ nombre: 'Consulta', duracionMin: 30, negocioId: negocio.id });
    cliente = await ds.getRepository(Cliente).save({
      nombre: 'Bruno',
      telefono: '+59899123456',
      negocioId: negocio.id,
    });
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  it('CP-S6-64: un horario ocupado del profesional elegido se rechaza con sus sugerencias y no crea el turno', async () => {
    await guardarTurno(flor, '10:00');
    // Eva está ocupada en los horarios que se sugieren: son los de Florencia.
    await guardarTurno(eva, '09:00');
    await guardarTurno(eva, '09:30');
    await guardarTurno(eva, '10:30');

    const respuesta = await crear(DUENA, { profesionalId: flor.id }).expect(
      409,
    );

    expect(respuesta.body).toMatchObject({
      motivo: 'OCUPADO',
      sugerencias: ['09:15', '09:30', '10:30'],
    });
    expect(await agenda(DUENA, `&profesionalId=${flor.id}`)).toHaveLength(1);
    await crear(DUENA, { profesionalId: eva.id }).expect(201);
  });

  it('CP-S6-83 (servidor): el dueño ve todas las agendas y filtra por profesional', async () => {
    const deFlor = await guardarTurno(flor, '10:00');
    const deEva = await guardarTurno(eva, '10:00');

    expect((await agenda(DUENA)).sort()).toEqual([deFlor.id, deEva.id].sort());
    expect(await agenda(DUENA, `&profesionalId=${eva.id}`)).toEqual([deEva.id]);
    const opciones = await pedir(DUENA, 'get', 'turnos/profesionales');
    expect(opciones.body).toEqual({
      agendaPropia: false,
      profesionales: [
        { id: flor.id, nombre: 'Florencia', servicioIds: null },
        { id: eva.id, nombre: 'Eva', servicioIds: null },
      ],
    });
  });

  it('CP-S6-84: el empleado que atiende recibe solo su agenda, sus pendientes de cierre y sus notificaciones', async () => {
    const deFlor = await guardarTurno(flor, '10:00');
    const deEva = await guardarTurno(eva, '10:00');
    await guardarTurno(flor, '09:00', AYER);
    const pasado = await guardarTurno(eva, '09:00', AYER);
    await ds.getRepository(Notificacion).save(
      [deFlor, deEva].map((turno) => ({
        negocioId: negocio.id,
        turnoId: turno.id,
        tipo: TipoNotificacion.CANCELACION_CLIENTE,
      })),
    );

    expect(await agenda(EVA)).toEqual([deEva.id]);
    // Pedir la agenda de otro devuelve igual la propia.
    expect(await agenda(EVA, `&profesionalId=${flor.id}`)).toEqual([deEva.id]);
    const pendientes = await pedir(EVA, 'get', 'turnos/pendientes-cierre');
    expect(pendientes.body).toMatchObject([{ id: pasado.id }]);
    const opciones = await pedir(EVA, 'get', 'turnos/profesionales');
    expect(opciones.body).toMatchObject({
      agendaPropia: true,
      profesionales: [{ id: eva.id }],
    });
    const suyas = await pedir(EVA, 'get', 'notificaciones').expect(200);
    expect(suyas.body).toMatchObject({
      noLeidas: 1,
      notificaciones: [{ turno: { id: deEva.id, profesional: 'Eva' } }],
    });

    // Marca como leídas solo las suyas.
    await pedir(EVA, 'post', 'notificaciones/leidas').expect(204);
    expect((await pedir(EVA, 'get', 'notificaciones')).body).toMatchObject({
      noLeidas: 0,
    });
    expect((await pedir(DUENA, 'get', 'notificaciones')).body).toMatchObject({
      noLeidas: 1,
    });
  });

  it('CP-S6-85: el empleado que atiende no puede editar, cancelar, cerrar ni cobrar un turno ajeno', async () => {
    const futuro = await guardarTurno(flor, '10:00');
    const pasado = await guardarTurno(flor, '09:00', AYER);
    const turno = `turnos/${futuro.id}`;
    const cerrable = `turnos/${pasado.id}`;

    await pedir(EVA, 'patch', turno, { horaInicio: '11:00' }).expect(404);
    await pedir(EVA, 'post', `${turno}/cancelar`).expect(404);
    await pedir(EVA, 'post', `${cerrable}/cierre`, {
      resultado: 'REALIZADO',
    }).expect(404);
    await pedir(EVA, 'patch', `${cerrable}/cierre`, { nota: 'x' }).expect(404);
    await pedir(EVA, 'post', `${cerrable}/cobro`, { monto: 100 }).expect(404);
    await pedir(EVA, 'post', `${cerrable}/devolucion`).expect(404);

    const turnos = ds.getRepository(Turno);
    expect(await turnos.findOneBy({ id: futuro.id })).toMatchObject({
      horaInicio: '10:00:00',
      estado: EstadoTurno.CONFIRMADO,
    });
    expect(await turnos.findOneBy({ id: pasado.id })).toMatchObject({
      resultado: null,
      notaCierre: null,
    });
    expect(await ds.getRepository(Pago).count()).toBe(0);
  });

  it('CP-S6-86: el empleado que atiende no crea turnos a nombre de otro; los suyos quedan a su nombre', async () => {
    await crear(EVA, { profesionalId: flor.id }).expect(403);
    expect(await agenda(DUENA)).toEqual([]);

    const propio = await crear(EVA).expect(201);
    expect(propio.body).toMatchObject({ profesional: { id: eva.id } });
    // Ya ocupada, el turno no pasa a Florencia aunque esté libre.
    await crear(EVA).expect(409);
  });

  it('CP-S6-87: el empleado con agenda que no atiende ve todas y agenda para cualquier profesional', async () => {
    await ds.getRepository(Profesional).update(eva.id, { atiende: false });
    const deFlor = await guardarTurno(flor, '09:00');

    expect(await agenda(EVA)).toEqual([deFlor.id]);
    const nuevo = await crear(EVA, { profesionalId: flor.id }).expect(201);
    expect(nuevo.body).toMatchObject({ profesional: { id: flor.id } });
  });

  it('rechaza un profesional que no realiza el servicio o que no es del negocio', async () => {
    const limpieza = await ds
      .getRepository(Servicio)
      .save({ nombre: 'Limpieza', duracionMin: 30, negocioId: negocio.id });
    await pedir(DUENA, 'patch', `profesionales/${eva.id}`, {
      todosLosServicios: false,
      servicioIds: [consulta.id],
    }).expect(200);

    for (const datos of [
      { servicioId: limpieza.id, profesionalId: eva.id },
      { profesionalId: cliente.id },
      { profesionalId: 'x' },
    ]) {
      const respuesta = await crear(DUENA, datos).expect(400);
      expect(respuesta.body).toMatchObject({
        campos: [{ campo: 'profesionalId' }],
      });
    }
  });
});
