import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import {
  Canal,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  OrigenMovimiento,
  Plantilla,
  ResultadoTurno,
} from '../../src/nucleo/entities/enums';
import { MovimientoFinanciero } from '../../src/nucleo/entities/movimiento-financiero.entity';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const AYER = sumarDias(HOY, -1);
const MANANA = sumarDias(HOY, 1);
const IAM_A = 'aaaaaaaa-0000-4000-8000-0000000000c1';
const IAM_B = 'bbbbbbbb-0000-4000-8000-0000000000c2';

interface TurnoRespuesta {
  id: string;
  estado: string;
  resultado: string | null;
  notaCierre: string | null;
  fechaCierre: string | null;
  pago: { metodo: string; estado: string } | null;
}

interface FichaRespuesta {
  proximos: { id: string }[];
  historial: {
    id: string;
    fecha: string;
    servicio: string;
    resultado: string;
    notaCierre: string | null;
  }[];
}

describe('Cierre de turno, historial, pendientes de cierre y cobro (CU 22)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocioA: Negocio;
  let negocioB: Negocio;
  let consulta: Servicio;
  let sinPrecio: Servicio;
  let ana: Cliente;

  const api = () => request(app.getHttpServer());
  const auth = (sub = IAM_A) => `Bearer ${firmarToken({ sub })}`;
  const turnos = (negocio = negocioA) => `/negocios/${negocio.id}/turnos`;

  function guardarTurno(datos: Partial<Turno> = {}) {
    return ds.getRepository(Turno).save({
      fecha: AYER,
      horaInicio: '10:00',
      horaFin: '10:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      negocioId: negocioA.id,
      clienteId: ana.id,
      servicioId: consulta.id,
      ...datos,
    });
  }

  const cerrar = (
    turnoId: string,
    datos: Record<string, unknown>,
    sub = IAM_A,
    negocio = negocioA,
  ) =>
    api()
      .post(`${turnos(negocio)}/${turnoId}/cierre`)
      .set('Authorization', auth(sub))
      .send(datos);

  const cobrar = (turnoId: string, datos: Record<string, unknown> = {}) =>
    api()
      .post(`${turnos()}/${turnoId}/cobro`)
      .set('Authorization', auth())
      .send(datos);

  const ficha = async () =>
    (
      await api()
        .get(`/negocios/${negocioA.id}/clientes/${ana.id}`)
        .set('Authorization', auth())
        .expect(200)
    ).body as FichaRespuesta;

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const [duenaA, duenoB] = await ds.getRepository(Usuario).save([
      { idIAM: IAM_A, nombre: 'Dueña A', correo: 'a@ejemplo.com' },
      { idIAM: IAM_B, nombre: 'Dueño B', correo: 'b@ejemplo.com' },
    ]);
    [negocioA, negocioB] = await ds.getRepository(Negocio).save([
      {
        nombre: 'Consultorio A',
        plantilla: Plantilla.ODONTOLOGIA,
        propietarioId: duenaA.id,
      },
      {
        nombre: 'Consultorio B',
        plantilla: Plantilla.NUTRICION,
        propietarioId: duenoB.id,
      },
    ]);
    [consulta, sinPrecio] = await ds.getRepository(Servicio).save([
      {
        nombre: 'Consulta',
        duracionMin: 30,
        precio: '1500.00',
        negocioId: negocioA.id,
      },
      { nombre: 'Evaluación', duracionMin: 30, negocioId: negocioA.id },
    ]);
    ana = await ds.getRepository(Cliente).save({
      nombre: 'Ana',
      telefono: '+59899123456',
      negocioId: negocioA.id,
    });
    app = await crearAppDePrueba(ds);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query('TRUNCATE "movimiento_financiero", "pago", "turno" CASCADE');
  });

  it('CP-S4-64: cerrar como "realizado" con nota registra el cierre y el turno pasa al historial del cliente', async () => {
    const turno = await guardarTurno();

    const respuesta = await cerrar(turno.id, {
      resultado: ResultadoTurno.REALIZADO,
      nota: 'Limpieza completa, volver en 6 meses',
    }).expect(200);

    expect(respuesta.body).toMatchObject({
      resultado: ResultadoTurno.REALIZADO,
      notaCierre: 'Limpieza completa, volver en 6 meses',
    });
    expect((respuesta.body as TurnoRespuesta).fechaCierre).not.toBeNull();
    const { historial, proximos } = await ficha();
    expect(historial).toEqual([
      expect.objectContaining({
        id: turno.id,
        fecha: AYER,
        servicio: 'Consulta',
        resultado: ResultadoTurno.REALIZADO,
        notaCierre: 'Limpieza completa, volver en 6 meses',
      }),
    ]);
    expect(proximos).toEqual([]);
  });

  it('CP-S4-65: cerrar como "no asistió" sin nota registra el cierre, porque la nota es opcional', async () => {
    const turno = await guardarTurno();

    const respuesta = await cerrar(turno.id, {
      resultado: ResultadoTurno.NO_ASISTIO,
    }).expect(200);

    expect(respuesta.body).toMatchObject({
      resultado: ResultadoTurno.NO_ASISTIO,
      notaCierre: null,
    });
  });

  it('rechaza un resultado inválido y el turno no cambia (soporte de CP-S4-66)', async () => {
    const turno = await guardarTurno();

    const respuesta = await cerrar(turno.id, { resultado: 'CANCELADO' }).expect(
      400,
    );

    expect((respuesta.body as { campos: { campo: string }[] }).campos).toEqual([
      expect.objectContaining({ campo: 'resultado' }),
    ]);
    expect(
      (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
        .resultado,
    ).toBeNull();
  });

  it('no permite cerrar un turno que todavía no ocurrió e informa el motivo (soporte de CP-S4-67)', async () => {
    const turno = await guardarTurno({ fecha: MANANA });

    const respuesta = await cerrar(turno.id, {
      resultado: ResultadoTurno.REALIZADO,
    }).expect(409);

    expect((respuesta.body as { message: string }).message).toBe(
      'Solo pueden cerrarse turnos cuya fecha y hora ya pasaron.',
    );
  });

  it('CP-S4-68: el backend rechaza el cierre de un turno cancelado (y de uno pendiente de pago)', async () => {
    const cancelado = await guardarTurno({ estado: EstadoTurno.CANCELADO });
    const pendiente = await guardarTurno({
      horaInicio: '11:00',
      horaFin: '11:30',
      estado: EstadoTurno.PENDIENTE_PAGO,
      canal: Canal.WEB,
    });

    for (const turno of [cancelado, pendiente]) {
      const respuesta = await cerrar(turno.id, {
        resultado: ResultadoTurno.REALIZADO,
      }).expect(409);
      expect((respuesta.body as { motivo: string }).motivo).toBe(
        'NO_CONFIRMADO',
      );
    }
  });

  it('de un turno cerrado se puede editar la nota (soporte de CP-S4-69)', async () => {
    const turno = await guardarTurno();
    await cerrar(turno.id, {
      resultado: ResultadoTurno.REALIZADO,
      nota: 'Primera',
    }).expect(200);

    const respuesta = await api()
      .patch(`${turnos()}/${turno.id}/cierre`)
      .set('Authorization', auth())
      .send({ nota: 'Nota corregida' })
      .expect(200);

    expect(respuesta.body).toMatchObject({
      resultado: ResultadoTurno.REALIZADO,
      notaCierre: 'Nota corregida',
    });
  });

  it('CP-S4-70: el backend rechaza cambiar el resultado de un turno cerrado y el resultado se mantiene', async () => {
    const turno = await guardarTurno();
    await cerrar(turno.id, { resultado: ResultadoTurno.REALIZADO }).expect(200);

    await api()
      .patch(`${turnos()}/${turno.id}/cierre`)
      .set('Authorization', auth())
      .send({ resultado: ResultadoTurno.NO_ASISTIO })
      .expect(400);
    const segunda = await cerrar(turno.id, {
      resultado: ResultadoTurno.NO_ASISTIO,
    }).expect(409);
    expect((segunda.body as { motivo: string }).motivo).toBe('YA_CERRADO');

    expect(
      (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
        .resultado,
    ).toBe(ResultadoTurno.REALIZADO);
  });

  it('un turno cerrado no se puede editar ni cancelar', async () => {
    const turno = await guardarTurno();
    await cerrar(turno.id, { resultado: ResultadoTurno.REALIZADO }).expect(200);

    await api()
      .post(`${turnos()}/${turno.id}/cancelar`)
      .set('Authorization', auth())
      .expect(409);
    await api()
      .patch(`${turnos()}/${turno.id}`)
      .set('Authorization', auth())
      .send({ notaCliente: 'otra' })
      .expect(409);
  });

  it('la ficha separa los próximos turnos del historial de cerrados (soporte de CP-S4-71 y CP-S4-72)', async () => {
    const pasado = await guardarTurno();
    const futuro = await guardarTurno({ fecha: MANANA });

    let datos = await ficha();
    expect(datos.historial).toEqual([]);
    expect(datos.proximos.map((t) => t.id)).toEqual([pasado.id, futuro.id]);

    await cerrar(pasado.id, { resultado: ResultadoTurno.REALIZADO }).expect(
      200,
    );
    datos = await ficha();
    expect(datos.historial.map((t) => t.id)).toEqual([pasado.id]);
    expect(datos.proximos.map((t) => t.id)).toEqual([futuro.id]);
  });

  it('CP-S4-74: un usuario del negocio B no puede cerrar un turno del negocio A y el turno no cambia', async () => {
    const turno = await guardarTurno();

    await cerrar(
      turno.id,
      { resultado: ResultadoTurno.REALIZADO },
      IAM_B,
    ).expect(403);
    // Con la ruta de su propio negocio, el turno de A no existe para B.
    await cerrar(
      turno.id,
      { resultado: ResultadoTurno.REALIZADO },
      IAM_B,
      negocioB,
    ).expect(404);

    expect(
      (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
        .resultado,
    ).toBeNull();
  });

  it('lista los pendientes de cierre: confirmados que ya empezaron y no se cerraron', async () => {
    const vencido = await guardarTurno({ fecha: sumarDias(HOY, -3) });
    const ayer = await guardarTurno();
    await guardarTurno({ fecha: MANANA });
    await guardarTurno({
      horaInicio: '12:00',
      horaFin: '12:30',
      estado: EstadoTurno.CANCELADO,
    });
    const cerrado = await guardarTurno({
      horaInicio: '15:00',
      horaFin: '15:30',
    });
    await cerrar(cerrado.id, { resultado: ResultadoTurno.REALIZADO }).expect(
      200,
    );

    const respuesta = await api()
      .get(`${turnos()}/pendientes-cierre`)
      .set('Authorization', auth())
      .expect(200);

    expect((respuesta.body as TurnoRespuesta[]).map((t) => t.id)).toEqual([
      vencido.id,
      ayer.id,
    ]);
    await api()
      .get(`${turnos()}/pendientes-cierre`)
      .set('Authorization', auth(IAM_B))
      .expect(403);
  });

  it('registrar el cobro de una reserva en efectivo marca el pago como cobrado y crea el ingreso', async () => {
    const turno = await guardarTurno({ canal: Canal.WEB });
    await ds.getRepository(Pago).save({
      turnoId: turno.id,
      monto: '1500.00',
      metodo: MetodoPago.EFECTIVO,
      estado: EstadoPago.PENDIENTE,
    });

    const respuesta = await cobrar(turno.id).expect(200);

    expect((respuesta.body as TurnoRespuesta).pago).toEqual({
      metodo: MetodoPago.EFECTIVO,
      estado: EstadoPago.APROBADO,
    });
    expect(await ds.getRepository(MovimientoFinanciero).find()).toEqual([
      expect.objectContaining({
        negocioId: negocioA.id,
        monto: '1500.00',
        origen: OrigenMovimiento.PAGO_TURNO,
        fecha: HOY,
      }),
    ]);
    // Una sola vez.
    const otra = await cobrar(turno.id).expect(409);
    expect((otra.body as { motivo: string }).motivo).toBe('YA_COBRADO');
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(1);
  });

  it('en un turno manual sin pago, el cobro crea el pago con el precio del servicio o con el monto indicado', async () => {
    const conPrecio = await guardarTurno();
    const editado = await guardarTurno({
      horaInicio: '11:00',
      horaFin: '11:30',
    });

    await cobrar(conPrecio.id).expect(200);
    await cobrar(editado.id, { monto: 1200 }).expect(200);

    const montos = (
      await ds.getRepository(Pago).find({ order: { monto: 'ASC' } })
    ).map((p) => [p.metodo, p.estado, p.monto]);
    expect(montos).toEqual([
      [MetodoPago.EFECTIVO, EstadoPago.APROBADO, '1200.00'],
      [MetodoPago.EFECTIVO, EstadoPago.APROBADO, '1500.00'],
    ]);
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(2);
  });

  it('si el servicio no tiene precio, el cobro exige el monto', async () => {
    const turno = await guardarTurno({ servicioId: sinPrecio.id });

    const respuesta = await cobrar(turno.id).expect(400);
    expect((respuesta.body as { campos: { campo: string }[] }).campos).toEqual([
      expect.objectContaining({ campo: 'monto' }),
    ]);
    await cobrar(turno.id, { monto: -3 }).expect(400);
    await cobrar(turno.id, { monto: 800 }).expect(200);
  });

  it('no registra cobros de turnos cancelados ni de turnos pagados en línea', async () => {
    const cancelado = await guardarTurno({ estado: EstadoTurno.CANCELADO });
    const enLinea = await guardarTurno({
      horaInicio: '11:00',
      horaFin: '11:30',
      canal: Canal.WEB,
    });
    await ds.getRepository(Pago).save({
      turnoId: enLinea.id,
      monto: '1500.00',
      metodo: MetodoPago.MERCADO_PAGO,
      estado: EstadoPago.APROBADO,
      idTransaccionMp: '555',
    });

    await cobrar(cancelado.id).expect(409);
    await cobrar(enLinea.id).expect(409);
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(0);
  });
});
