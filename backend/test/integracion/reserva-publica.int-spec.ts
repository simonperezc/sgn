import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import {
  ahoraEnUruguay,
  aHora,
  diaDeLaSemana,
} from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Canal, EstadoTurno, Plantilla } from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { LIMITE_PUBLICO } from '../../src/nucleo/reservas/limite-peticiones';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

// Las reservas públicas solo aceptan fechas de los próximos 60 días.
const HOY = ahoraEnUruguay().fecha;
const FECHA = sumarDias(HOY, 7);
const OTRO_DIA = sumarDias(HOY, 8);
const DIAS = [
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
] as const;
const todosLosDias = (inicio: string, fin: string) =>
  Object.fromEntries(DIAS.map((dia) => [dia, [{ inicio, fin }]]));
const IAM_A = 'aaaaaaaa-0000-4000-8000-0000000000e1';
const IAM_B = 'bbbbbbbb-0000-4000-8000-0000000000e2';

interface NegocioPublicoRespuesta {
  nombre: string;
  servicios: { id: string; nombre: string; precio: string | null }[];
  pagoEnLinea: boolean;
}

interface DisponibilidadRespuesta {
  atiende: boolean;
  horarios: string[];
}

describe('Formulario público de reserva: negocio y horarios libres (CU 7)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocioA: Negocio;
  let negocioB: Negocio;
  let sinServicios: Negocio;
  let consulta: Servicio;
  let limpieza: Servicio;
  let servicioB: Servicio;
  let anaA: Cliente;
  let anaB: Cliente;

  const api = () => request(app.getHttpServer());
  const publico = (id: string) => `/publico/negocios/${id}`;

  async function horarios(
    negocio = negocioA,
    servicio = consulta,
    fecha = FECHA,
  ): Promise<string[]> {
    const respuesta = await api()
      .get(`${publico(negocio.id)}/disponibilidad`)
      .query({ servicioId: servicio.id, fecha })
      .expect(200);
    return (respuesta.body as DisponibilidadRespuesta).horarios;
  }

  function guardarTurno(
    horaInicio: string,
    horaFin: string,
    datos: Partial<Turno> = {},
    negocio = negocioA,
  ) {
    return ds.getRepository(Turno).save({
      fecha: FECHA,
      horaInicio,
      horaFin,
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      negocioId: negocio.id,
      clienteId: negocio === negocioA ? anaA.id : anaB.id,
      servicioId: negocio === negocioA ? consulta.id : servicioB.id,
      ...datos,
    });
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const [duenaA, duenoB] = await ds.getRepository(Usuario).save([
      { idIAM: IAM_A, nombre: 'Dueña A', correo: 'a@ejemplo.com' },
      { idIAM: IAM_B, nombre: 'Dueño B', correo: 'b@ejemplo.com' },
    ]);
    [negocioA, negocioB, sinServicios] = await ds.getRepository(Negocio).save([
      {
        nombre: 'Consultorio A',
        horarioDisponible: todosLosDias('09:00', '12:00'),
        plantilla: Plantilla.ODONTOLOGIA,
        propietarioId: duenaA.id,
      },
      {
        nombre: 'Consultorio B',
        horarioDisponible: todosLosDias('09:00', '12:00'),
        plantilla: Plantilla.NUTRICION,
        propietarioId: duenoB.id,
      },
      {
        nombre: 'Recién creado',
        horarioDisponible: todosLosDias('09:00', '12:00'),
        plantilla: Plantilla.GENERICO,
        propietarioId: duenaA.id,
      },
    ]);
    [consulta, limpieza, servicioB] = await ds.getRepository(Servicio).save([
      {
        nombre: 'Consulta',
        duracionMin: 30,
        precio: '1500.00',
        negocioId: negocioA.id,
      },
      { nombre: 'Limpieza', duracionMin: 60, negocioId: negocioA.id },
      { nombre: 'Control', duracionMin: 30, negocioId: negocioB.id },
    ]);
    await ds.getRepository(Servicio).save({
      nombre: 'Dado de baja',
      duracionMin: 30,
      activo: false,
      negocioId: negocioA.id,
    });
    [anaA, anaB] = await ds.getRepository(Cliente).save([
      { nombre: 'Ana', telefono: '+59899123456', negocioId: negocioA.id },
      { nombre: 'Ana', telefono: '+59899123456', negocioId: negocioB.id },
    ]);
    app = await crearAppDePrueba(ds);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.getRepository(Turno).deleteAll();
  });

  it('muestra el negocio sin sesión, solo con sus servicios activos (soporte de CP-S4-01 y CP-S4-03)', async () => {
    const respuesta = await api().get(publico(negocioA.id)).expect(200);
    const negocio = respuesta.body as NegocioPublicoRespuesta;

    expect(negocio.nombre).toBe('Consultorio A');
    expect(negocio.servicios.map((s) => s.nombre)).toEqual([
      'Consulta',
      'Limpieza',
    ]);
    expect(negocio.servicios[0].precio).toBe('1500.00');
    // Con Mercado Pago configurado (simulado en las pruebas).
    expect(negocio.pagoEnLinea).toBe(true);
    // Nada del propietario ni de la configuración interna.
    expect(Object.keys(negocio).sort()).toEqual([
      'contacto',
      'direccion',
      'id',
      'nombre',
      'pagoEnLinea',
      'servicios',
      'tieneFoto',
    ]);
  });

  it('un enlace de un negocio que no existe responde 404 sin detalles técnicos (soporte de CP-S4-02)', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', 'no-es-un-id']) {
      const respuesta = await api().get(publico(id)).expect(404);
      expect((respuesta.body as { message: string }).message).toBe(
        'No encontramos el negocio',
      );
    }
  });

  it('un negocio sin servicios devuelve la lista vacía (soporte de CP-S4-04)', async () => {
    const respuesta = await api().get(publico(sinServicios.id)).expect(200);
    expect((respuesta.body as NegocioPublicoRespuesta).servicios).toEqual([]);
  });

  it('ofrece solo horarios libres y dentro del horario de atención (soporte de CP-S4-05)', async () => {
    await guardarTurno('10:00', '10:30');

    expect(await horarios()).toEqual([
      '09:00',
      '09:30',
      '10:30',
      '11:00',
      '11:30',
    ]);
    // 60 minutos: no pisa el turno de las 10:00 y se ofrece justo cuando termina.
    expect(await horarios(negocioA, limpieza)).toEqual([
      '09:00',
      '10:30',
      '11:00',
    ]);
  });

  it('informa cuando el negocio no atiende ese día (soporte de CP-S4-08)', async () => {
    const dia = diaDeLaSemana(FECHA);
    await ds.getRepository(Negocio).update(negocioA.id, {
      horarioDisponible: { ...todosLosDias('09:00', '12:00'), [dia]: [] },
    });
    try {
      const respuesta = await api()
        .get(`${publico(negocioA.id)}/disponibilidad`)
        .query({ servicioId: consulta.id, fecha: FECHA })
        .expect(200);
      expect(respuesta.body).toEqual({
        fecha: FECHA,
        atiende: false,
        horarios: [],
      });
    } finally {
      await ds.getRepository(Negocio).update(negocioA.id, {
        horarioDisponible: todosLosDias('09:00', '12:00'),
      });
    }
  });

  it('CP-S4-09: el horario de un turno cancelado desde el panel vuelve a ofrecerse', async () => {
    const turno = await guardarTurno('10:00', '10:30');
    expect(await horarios()).not.toContain('10:00');

    await api()
      .post(`/negocios/${negocioA.id}/turnos/${turno.id}/cancelar`)
      .set('Authorization', `Bearer ${firmarToken({ sub: IAM_A })}`)
      .expect(200);

    expect(await horarios()).toContain('10:00');
  });

  it('CP-S4-10: un turno del negocio A no ocupa el mismo horario en el negocio B', async () => {
    await guardarTurno('10:00', '10:30');

    expect(await horarios(negocioA)).not.toContain('10:00');
    expect(await horarios(negocioB, servicioB)).toContain('10:00');
  });

  it('una reserva pendiente de pago ocupa el horario mientras está retenida y lo libera al vencer', async () => {
    const retenida = await guardarTurno('10:00', '10:30', {
      estado: EstadoTurno.PENDIENTE_PAGO,
      canal: Canal.WEB,
      retenidoHasta: new Date(Date.now() + 15 * 60_000),
    });
    expect(await horarios()).not.toContain('10:00');

    await ds
      .getRepository(Turno)
      .update(retenida.id, { retenidoHasta: new Date(Date.now() - 1000) });
    expect(await horarios()).toContain('10:00');
  });

  it('una reserva vencida no impide el alta manual ni aparece en la agenda', async () => {
    await guardarTurno('10:00', '10:30', {
      estado: EstadoTurno.PENDIENTE_PAGO,
      canal: Canal.WEB,
      retenidoHasta: new Date(Date.now() - 1000),
    });
    const auth = `Bearer ${firmarToken({ sub: IAM_A })}`;

    await api()
      .post(`/negocios/${negocioA.id}/turnos`)
      .set('Authorization', auth)
      .send({
        clienteId: anaA.id,
        servicioId: consulta.id,
        fecha: FECHA,
        horaInicio: '10:00',
      })
      .expect(201);

    const agenda = await api()
      .get(`/negocios/${negocioA.id}/turnos`)
      .query({ fecha: FECHA })
      .set('Authorization', auth)
      .expect(200);
    expect(
      (agenda.body as { estado: string }[]).map((turno) => turno.estado),
    ).toEqual([EstadoTurno.CONFIRMADO]);
  });

  it('al cambiar la duración de un servicio no se ajustan las reservas vencidas', async () => {
    const vencida = await guardarTurno('10:00', '10:30', {
      estado: EstadoTurno.PENDIENTE_PAGO,
      canal: Canal.WEB,
      retenidoHasta: new Date(Date.now() - 1000),
    });
    // Ocupa justo después: con 45 minutos, la vencida chocaría si se tuviera en cuenta.
    await guardarTurno('10:30', '11:00');

    await api()
      .patch(`/negocios/${negocioA.id}/servicios/${consulta.id}`)
      .set('Authorization', `Bearer ${firmarToken({ sub: IAM_A })}`)
      .send({ duracionMin: 45 })
      .expect(200);

    const guardada = await ds
      .getRepository(Turno)
      .findOneByOrFail({ id: vencida.id });
    expect(guardada.horaFin).toBe('10:30:00');
    await ds.getRepository(Servicio).update(consulta.id, { duracionMin: 30 });
  });

  it('rechaza fechas pasadas, fuera de los próximos 60 días o mal formadas', async () => {
    for (const fecha of [
      sumarDias(HOY, -1),
      sumarDias(HOY, 61),
      '2026-13-01',
    ]) {
      await api()
        .get(`${publico(negocioA.id)}/disponibilidad`)
        .query({ servicioId: consulta.id, fecha })
        .expect(400);
    }
    expect(await horarios(negocioA, consulta, sumarDias(HOY, 60))).toHaveLength(
      6,
    );
  });

  it('no acepta un servicio de otro negocio ni uno dado de baja', async () => {
    await api()
      .get(`${publico(negocioA.id)}/disponibilidad`)
      .query({ servicioId: servicioB.id, fecha: OTRO_DIA })
      .expect(404);
  });

  it('CP-S4-19: con 100 turnos en la fecha, la consulta de horarios responde en menos de 2 segundos', async () => {
    const duracion = 10;
    await ds.getRepository(Negocio).update(negocioA.id, {
      horarioDisponible: todosLosDias('00:00', '23:59'),
    });
    try {
      await ds.getRepository(Turno).save(
        Array.from({ length: 100 }, (_, i) => ({
          fecha: FECHA,
          horaInicio: aHora(i * duracion),
          horaFin: aHora((i + 1) * duracion),
          estado: EstadoTurno.CONFIRMADO,
          canal: Canal.MANUAL,
          negocioId: negocioA.id,
          clienteId: anaA.id,
          servicioId: consulta.id,
        })),
      );
      expect(
        await ds
          .getRepository(Turno)
          .countBy({ negocioId: negocioA.id, fecha: FECHA }),
      ).toBe(100);

      const inicio = performance.now();
      const libres = await horarios();
      const ms = performance.now() - inicio;

      // Los 100 turnos ocupan de 00:00 a 16:40: el primer horario libre es 16:40.
      expect(libres[0]).toBe('16:40');
      expect(ms).toBeLessThan(2000);
    } finally {
      await ds.getRepository(Negocio).update(negocioA.id, {
        horarioDisponible: todosLosDias('09:00', '12:00'),
      });
    }
  });

  it(`limita a ${LIMITE_PUBLICO} pedidos por minuto y por IP las rutas públicas (RNF-11)`, async () => {
    // App nueva: el conteo de pedidos empieza de cero.
    const appLimitada = await crearAppDePrueba(ds);
    try {
      const pedir = () =>
        request(appLimitada.getHttpServer()).get(publico(negocioA.id));
      for (let i = 0; i < LIMITE_PUBLICO; i++) {
        await pedir().expect(200);
      }
      const bloqueado = await pedir().expect(429);
      expect((bloqueado.body as { message: string }).message).toMatch(
        /^Hiciste demasiados pedidos seguidos/,
      );
    } finally {
      await appLimitada.close();
    }
  });
});
