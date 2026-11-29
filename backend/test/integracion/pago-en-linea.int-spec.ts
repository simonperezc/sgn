import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import {
  DestinatarioPolitica,
  PoliticaPrivacidad,
} from '../../src/consentimiento/entities/politica-privacidad.entity';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import {
  Canal,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  OrigenMovimiento,
  Plantilla,
  TipoMovimiento,
} from '../../src/nucleo/entities/enums';
import { MovimientoFinanciero } from '../../src/nucleo/entities/movimiento-financiero.entity';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { OPCIONES_LIMITE } from '../../src/nucleo/reservas/limite-peticiones';
import {
  RETENCION_MIN,
  sumarDias,
} from '../../src/nucleo/reservas/reserva-publica.service';
import { firmar, MercadoPagoFalso } from '../utils/mercado-pago-falso';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const FECHA = sumarDias(ahoraEnUruguay().fecha, 7);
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
const IAM_A = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const IAM_B = 'bbbbbbbb-0000-4000-8000-0000000000b2';

interface ReservaRespuesta {
  reservaId: string;
  estado: string;
  estadoPago: string;
  metodoPago: string;
  urlPago?: string;
}

describe('Pago en línea con Mercado Pago (CU 8)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let mp: MercadoPagoFalso;
  let negocioA: Negocio;
  let negocioB: Negocio;
  let consultaA: Servicio;
  let consultaB: Servicio;
  let sinPrecio: Servicio;
  let politica: PoliticaPrivacidad;
  let notificaciones = 0;

  const api = () => request(app.getHttpServer());

  function reservar(
    datos: Record<string, unknown> = {},
    negocio = negocioA,
    servicio = consultaA,
  ) {
    return api()
      .post(`/publico/negocios/${negocio.id}/reservas`)
      .send({
        servicioId: servicio.id,
        fecha: FECHA,
        horaInicio: '09:00',
        nombre: 'Ana',
        telefono: '099 123 456',
        politicaId: politica.id,
        metodoPago: MetodoPago.MERCADO_PAGO,
        ...datos,
      });
  }

  async function reservaEnLinea(
    datos: Record<string, unknown> = {},
    negocio = negocioA,
    servicio = consultaA,
  ): Promise<{ reserva: ReservaRespuesta; pago: Pago }> {
    const respuesta = await reservar(datos, negocio, servicio).expect(201);
    const reserva = respuesta.body as ReservaRespuesta;
    const pago = await ds
      .getRepository(Pago)
      .findOneByOrFail({ turnoId: reserva.reservaId });
    return { reserva, pago };
  }

  /** Notificación de Mercado Pago, firmada como la envía Mercado Pago. */
  function notificar(idPagoMp: string, firma?: string) {
    const idPedido = `pedido-${++notificaciones}`;
    return api()
      .post('/webhooks/mercadopago')
      .query({ 'data.id': idPagoMp, type: 'payment' })
      .set('x-request-id', idPedido)
      .set('x-signature', firma ?? firmar(idPagoMp, idPedido))
      .send({
        type: 'payment',
        action: 'payment.updated',
        data: { id: idPagoMp },
      });
  }

  async function horarios(negocio = negocioA, servicio = consultaA) {
    const respuesta = await api()
      .get(`/publico/negocios/${negocio.id}/disponibilidad`)
      .query({ servicioId: servicio.id, fecha: FECHA })
      .expect(200);
    return (respuesta.body as { horarios: string[] }).horarios;
  }

  const turnoDe = (id: string) =>
    ds.getRepository(Turno).findOneByOrFail({ id });

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const [duenaA, duenoB] = await ds.getRepository(Usuario).save([
      { idIAM: IAM_A, nombre: 'Dueña A', correo: 'a@ejemplo.com' },
      { idIAM: IAM_B, nombre: 'Dueño B', correo: 'b@ejemplo.com' },
    ]);
    [negocioA, negocioB] = await ds.getRepository(Negocio).save([
      {
        nombre: 'Consultorio A',
        horarioDisponible: HORARIO,
        plantilla: Plantilla.ODONTOLOGIA,
        propietarioId: duenaA.id,
      },
      {
        nombre: 'Consultorio B',
        horarioDisponible: HORARIO,
        plantilla: Plantilla.NUTRICION,
        propietarioId: duenoB.id,
      },
    ]);
    [consultaA, consultaB, sinPrecio] = await ds.getRepository(Servicio).save([
      {
        nombre: 'Consulta',
        duracionMin: 30,
        precio: '1500.00',
        negocioId: negocioA.id,
      },
      {
        nombre: 'Control',
        duracionMin: 30,
        precio: '900.00',
        negocioId: negocioB.id,
      },
      { nombre: 'Evaluación', duracionMin: 30, negocioId: negocioA.id },
    ]);
    politica = await ds.getRepository(PoliticaPrivacidad).findOneByOrFail({
      destinatario: DestinatarioPolitica.CLIENTE,
      version: '1.0',
    });
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "movimiento_financiero", "pago", "turno", "consentimiento_informado", "cliente" CASCADE',
    );
    mp = new MercadoPagoFalso();
    app = await crearAppDePrueba(
      ds,
      { ...OPCIONES_LIMITE, skipIf: () => true },
      mp,
    );
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await ds.destroy();
  });

  it('ofrece el pago en línea solo si Mercado Pago está configurado (soporte de CP-S4-28)', async () => {
    const conMp = await api()
      .get(`/publico/negocios/${negocioA.id}`)
      .expect(200);
    expect((conMp.body as { pagoEnLinea: boolean }).pagoEnLinea).toBe(true);

    mp.activo = false;
    const sinMp = await api()
      .get(`/publico/negocios/${negocioA.id}`)
      .expect(200);
    expect((sinMp.body as { pagoEnLinea: boolean }).pagoEnLinea).toBe(false);
  });

  it('CP-S4-29: crea el pago por el precio del servicio y devuelve el checkout de Mercado Pago por HTTPS', async () => {
    const { reserva, pago } = await reservaEnLinea();

    expect(reserva.urlPago).toMatch(/^https:\/\//);
    expect(mp.preferencias).toHaveLength(1);
    const [preferencia] = mp.preferencias;
    expect(preferencia.monto).toBe(1500);
    expect(preferencia.referencia).toBe(pago.id);
    expect(preferencia.urlVuelta).toBe(
      `https://sgn.ejemplo.uy/reservar/${negocioA.id}/resultado?reserva=${reserva.reservaId}`,
    );
    expect(pago).toMatchObject({
      metodo: MetodoPago.MERCADO_PAGO,
      estado: EstadoPago.PENDIENTE,
      monto: '1500.00',
      idPreferenciaMp: 'pref-1',
    });

    // El horario queda retenido 15 minutos y el pago vence a la misma hora.
    const turno = await turnoDe(reserva.reservaId);
    expect(turno.estado).toBe(EstadoTurno.PENDIENTE_PAGO);
    expect(turno.canal).toBe(Canal.WEB);
    const minutos =
      ((turno.retenidoHasta as Date).getTime() - Date.now()) / 60_000;
    expect(minutos).toBeGreaterThan(RETENCION_MIN - 1);
    expect(minutos).toBeLessThanOrEqual(RETENCION_MIN);
    expect(preferencia.vence.getTime()).toBe(
      (turno.retenidoHasta as Date).getTime(),
    );
  });

  it('CP-S4-30: con el pago aprobado, confirma el turno, registra "Pagado" y crea el ingreso en finanzas', async () => {
    const { reserva, pago } = await reservaEnLinea();
    mp.pagar('1001', pago.id, 'approved', 1500);

    await notificar('1001').expect(200);

    const turno = await turnoDe(reserva.reservaId);
    expect(turno.estado).toBe(EstadoTurno.CONFIRMADO);
    expect(turno.retenidoHasta).toBeNull();
    const pagado = await ds
      .getRepository(Pago)
      .findOneByOrFail({ id: pago.id });
    expect(pagado.estado).toBe(EstadoPago.APROBADO);
    expect(pagado.idTransaccionMp).toBe('1001');
    const ingresos = await ds.getRepository(MovimientoFinanciero).find();
    expect(ingresos).toEqual([
      expect.objectContaining({
        negocioId: negocioA.id,
        tipo: TipoMovimiento.INGRESO,
        monto: '1500.00',
        origen: OrigenMovimiento.PAGO_TURNO,
        pagoId: pago.id,
        fecha: ahoraEnUruguay().fecha,
      }),
    ]);
  });

  it('CP-S4-31: antes del resultado del pago, el turno no figura confirmado', async () => {
    const { reserva, pago } = await reservaEnLinea();
    mp.pagar('1002', pago.id, 'in_process', 1500);
    await notificar('1002').expect(200);

    expect((await turnoDe(reserva.reservaId)).estado).toBe(
      EstadoTurno.PENDIENTE_PAGO,
    );
    const estado = await api()
      .get(`/publico/negocios/${negocioA.id}/reservas/${reserva.reservaId}`)
      .expect(200);
    expect(estado.body).toMatchObject({
      estado: 'PENDIENTE',
      estadoPago: EstadoPago.PENDIENTE,
    });
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(0);
  });

  it('CP-S4-32: mientras el pago está pendiente, el horario retenido no se ofrece a otro cliente', async () => {
    await reservaEnLinea();

    expect(await horarios()).not.toContain('09:00');
    await reservar({
      telefono: '099 222 333',
      metodoPago: MetodoPago.EFECTIVO,
    }).expect(409);
  });

  it('CP-S4-33: con el pago rechazado, no confirma el turno, libera el horario e informa que no se completó', async () => {
    const { reserva, pago } = await reservaEnLinea();
    mp.pagar('1003', pago.id, 'rejected', 1500);

    await notificar('1003').expect(200);

    expect((await turnoDe(reserva.reservaId)).estado).not.toBe(
      EstadoTurno.CONFIRMADO,
    );
    expect(
      (await ds.getRepository(Pago).findOneByOrFail({ id: pago.id })).estado,
    ).toBe(EstadoPago.RECHAZADO);
    expect(await horarios()).toContain('09:00');
    const estado = await api()
      .get(`/publico/negocios/${negocioA.id}/reservas/${reserva.reservaId}`)
      .expect(200);
    expect((estado.body as { estado: string }).estado).toBe('NO_CONFIRMADA');
  });

  it('CP-S4-34: si el cliente abandona el checkout, al vencer la retención no se confirma y el horario se libera', async () => {
    const { reserva } = await reservaEnLinea();
    // Sin notificación de Mercado Pago: pasan los 15 minutos.
    await ds.getRepository(Turno).update(reserva.reservaId, {
      retenidoHasta: new Date(Date.now() - 1000),
    });

    expect(await horarios()).toContain('09:00');
    const estado = await api()
      .get(`/publico/negocios/${negocioA.id}/reservas/${reserva.reservaId}`)
      .expect(200);
    expect((estado.body as { estado: string }).estado).toBe('NO_CONFIRMADA');
  });

  it('CP-S4-35: la misma notificación de pago aprobado por segunda vez no duplica el ingreso ni cambia el turno', async () => {
    const { reserva, pago } = await reservaEnLinea();
    mp.pagar('1004', pago.id, 'approved', 1500);

    await notificar('1004').expect(200);
    const confirmado = await turnoDe(reserva.reservaId);
    await notificar('1004').expect(200);
    await Promise.all([notificar('1004'), notificar('1004')]);

    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(1);
    expect(await turnoDe(reserva.reservaId)).toEqual(confirmado);
  });

  it('CP-S4-36: una notificación sin firma válida se ignora y el turno no se confirma', async () => {
    const { reserva, pago } = await reservaEnLinea();
    mp.pagar('1005', pago.id, 'approved', 1500);

    await notificar('1005', 'ts=1,v1=' + 'a'.repeat(64)).expect(401);
    await api()
      .post('/webhooks/mercadopago')
      .query({ 'data.id': '1005', type: 'payment' })
      .send({ type: 'payment', data: { id: '1005' } })
      .expect(401);

    expect(mp.consultas).toBe(0);
    expect((await turnoDe(reserva.reservaId)).estado).toBe(
      EstadoTurno.PENDIENTE_PAGO,
    );
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(0);
  });

  it('CP-S4-37: si Mercado Pago no está disponible, lo informa sin detalles técnicos, no guarda nada y ofrece efectivo', async () => {
    mp.caido = true;

    const respuesta = await reservar().expect(409);
    expect(respuesta.body).toEqual({
      message:
        'El pago en línea no está disponible en este momento. Podés reservar y pagar en efectivo.',
      motivo: 'PAGO_EN_LINEA_NO_DISPONIBLE',
    });
    expect(await ds.getRepository(Turno).count()).toBe(0);
    expect(await ds.getRepository(Cliente).count()).toBe(0);

    await reservar({ metodoPago: MetodoPago.EFECTIVO }).expect(201);
  });

  it('un servicio sin precio no se puede pagar en línea', async () => {
    const respuesta = await reservar({}, negocioA, sinPrecio).expect(409);
    expect((respuesta.body as { motivo: string }).motivo).toBe(
      'PAGO_EN_LINEA_NO_DISPONIBLE',
    );
    expect(mp.preferencias).toHaveLength(0);
  });

  it('CP-S4-41: cada ingreso aparece solo en las finanzas del negocio del turno', async () => {
    const a = await reservaEnLinea();
    const b = await reservaEnLinea(
      { telefono: '099 777 888' },
      negocioB,
      consultaB,
    );
    mp.pagar('2001', a.pago.id, 'approved', 1500);
    mp.pagar('2002', b.pago.id, 'approved', 900);

    await notificar('2001').expect(200);
    await notificar('2002').expect(200);

    const ingresos = await ds.getRepository(MovimientoFinanciero).find();
    expect(ingresos.map((m) => [m.negocioId, m.monto]).sort()).toEqual(
      [
        [negocioA.id, '1500.00'],
        [negocioB.id, '900.00'],
      ].sort(),
    );
  });

  it('CP-S4-42: de un pago aprobado solo se guardan el identificador de la transacción y su estado, sin datos de la tarjeta', async () => {
    const { pago } = await reservaEnLinea();
    mp.pagar('1006', pago.id, 'approved', 1500);
    await notificar('1006').expect(200);

    const columnas = (
      await ds.query<{ column_name: string }[]>(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'pago' ORDER BY column_name`,
      )
    ).map((c) => c.column_name);
    expect(columnas).toEqual([
      'actualizado_en',
      'creado_en',
      'estado',
      'id',
      'id_preferencia_mp',
      'id_transaccion_mp',
      'metodo',
      'monto',
      'turno_id',
    ]);
    const [fila] =
      await ds.query<Record<string, unknown>[]>('SELECT * FROM pago');
    expect(fila).toMatchObject({
      id_transaccion_mp: '1006',
      estado: 'APROBADO',
    });
  });

  it('al volver de Mercado Pago con payment_id, consulta el pago y confirma aunque la notificación no haya llegado', async () => {
    const { reserva, pago } = await reservaEnLinea();
    mp.pagar('1007', pago.id, 'approved', 1500);

    const estado = await api()
      .get(`/publico/negocios/${negocioA.id}/reservas/${reserva.reservaId}`)
      .query({ payment_id: '1007' })
      .expect(200);

    expect(estado.body).toMatchObject({
      estado: 'CONFIRMADA',
      estadoPago: EstadoPago.APROBADO,
      metodoPago: MetodoPago.MERCADO_PAGO,
      servicio: 'Consulta',
    });
    expect(JSON.stringify(estado.body)).not.toContain('Ana');
  });

  it('un pago aprobado tarde, con el horario ya tomado, queda como pago a devolver y no se cuenta como ingreso', async () => {
    const { reserva, pago } = await reservaEnLinea();
    await ds.getRepository(Turno).update(reserva.reservaId, {
      retenidoHasta: new Date(Date.now() - 1000),
    });
    await reservar({
      telefono: '099 222 333',
      metodoPago: MetodoPago.EFECTIVO,
    }).expect(201);
    mp.pagar('1008', pago.id, 'approved', 1500);

    await notificar('1008').expect(200);

    expect((await turnoDe(reserva.reservaId)).estado).toBe(
      EstadoTurno.CANCELADO,
    );
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(0);
    const agenda = await api()
      .get(`/negocios/${negocioA.id}/turnos`)
      .query({ fecha: FECHA })
      .set('Authorization', `Bearer ${firmarToken({ sub: IAM_A })}`)
      .expect(200);
    expect(
      (agenda.body as { estado: string; pago: unknown }[]).map((t) => [
        t.estado,
        t.pago,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          EstadoTurno.CANCELADO,
          { metodo: MetodoPago.MERCADO_PAGO, estado: EstadoPago.APROBADO },
        ],
        [
          EstadoTurno.CONFIRMADO,
          { metodo: MetodoPago.EFECTIVO, estado: EstadoPago.PENDIENTE },
        ],
      ]),
    );
  });

  it('si el pago se rechaza y el cliente reintenta con otra tarjeta aprobada, el turno se confirma', async () => {
    const { reserva, pago } = await reservaEnLinea();
    mp.pagar('1009', pago.id, 'rejected', 1500);
    mp.pagar('1010', pago.id, 'approved', 1500);

    await notificar('1009').expect(200);
    await notificar('1010').expect(200);

    expect((await turnoDe(reserva.reservaId)).estado).toBe(
      EstadoTurno.CONFIRMADO,
    );
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(1);
  });

  it('la agenda muestra el estado de pago de cada turno (soporte de CP-S4-40)', async () => {
    const enLinea = await reservaEnLinea();
    mp.pagar('1011', enLinea.pago.id, 'approved', 1500);
    await notificar('1011').expect(200);
    await reservar({
      horaInicio: '10:00',
      telefono: '099 222 333',
      metodoPago: MetodoPago.EFECTIVO,
    }).expect(201);
    await api()
      .post(`/negocios/${negocioA.id}/turnos`)
      .set('Authorization', `Bearer ${firmarToken({ sub: IAM_A })}`)
      .send({
        clienteNuevo: { nombre: 'Beto', telefono: '099 444 555' },
        servicioId: consultaA.id,
        fecha: FECHA,
        horaInicio: '11:00',
      })
      .expect(201);

    const agenda = await api()
      .get(`/negocios/${negocioA.id}/turnos`)
      .query({ fecha: FECHA })
      .set('Authorization', `Bearer ${firmarToken({ sub: IAM_A })}`)
      .expect(200);
    expect((agenda.body as { pago: unknown }[]).map((t) => t.pago)).toEqual([
      { metodo: MetodoPago.MERCADO_PAGO, estado: EstadoPago.APROBADO },
      { metodo: MetodoPago.EFECTIVO, estado: EstadoPago.PENDIENTE },
      null,
    ]);
  });
});
