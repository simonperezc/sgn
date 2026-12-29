import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SesionTratamiento } from '../../src/modulos/odontologia/entities/sesion-tratamiento.entity';
import { Tratamiento } from '../../src/modulos/odontologia/entities/tratamiento.entity';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import {
  Canal,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  OrigenMovimiento,
  Plantilla,
  ResultadoTurno,
  TipoMovimiento,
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
const DUENA = 'aaaaaaaa-0000-4000-8000-000000000801';
const OTRO = 'bbbbbbbb-0000-4000-8000-000000000802';
const EVA = 'cccccccc-0000-4000-8000-000000000803';

interface Vista {
  presupuesto: {
    montoTotal: string;
    estado: string;
    saldoPendiente: string;
    pagos: { id: string; monto: string; fecha: string; anulado: boolean }[];
  } | null;
  cobradoEnTurnos: string;
}

describe('Presupuestos y pagos parciales (CU 15, RF-61 a RF-63)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocio: Negocio;
  let ajeno: Negocio;
  let consulta: Servicio;
  let ana: Cliente;
  let tratamiento: Tratamiento;

  function pedir(
    sub: string,
    metodo: 'get' | 'post' | 'patch',
    ruta: string,
    datos?: object,
    negocioId = negocio.id,
  ) {
    return request(app.getHttpServer())
      [metodo](`/negocios/${negocioId}/${ruta}`)
      .set('Authorization', `Bearer ${firmarToken({ sub })}`)
      .send(datos);
  }
  const ruta = (final = '') =>
    `odontologia/tratamientos/${tratamiento.id}/presupuesto${final}`;
  const presupuestar = (montoTotal: unknown) =>
    pedir(DUENA, 'post', ruta(), { montoTotal });
  const responder = (estado: string) =>
    pedir(DUENA, 'post', ruta('/respuesta'), { estado });
  const pagar = (monto: unknown, sub = DUENA) =>
    pedir(sub, 'post', ruta('/pagos'), { monto });
  async function aceptado(montoTotal: number): Promise<void> {
    await presupuestar(montoTotal).expect(201);
    await responder('ACEPTADO').expect(200);
  }
  async function ver(): Promise<Vista> {
    const respuesta = await pedir(DUENA, 'get', ruta()).expect(200);
    return respuesta.body as Vista;
  }
  const saldo = async () => (await ver()).presupuesto?.saldoPendiente;
  const movimientos = () =>
    ds
      .getRepository(MovimientoFinanciero)
      .find({ where: { negocioId: negocio.id }, order: { creadoEn: 'ASC' } });

  /** Un turno de ayer, vinculado al tratamiento. */
  async function sesion(
    horaInicio: string,
    extra: Partial<Turno> = {},
  ): Promise<Turno> {
    const turno = await ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: ana.id,
      servicioId: consulta.id,
      fecha: AYER,
      horaInicio,
      horaFin: '23:00',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      ...extra,
    } as Turno);
    await ds
      .getRepository(SesionTratamiento)
      .insert({ turnoId: turno.id, tratamientoId: tratamiento.id });
    return turno;
  }
  async function estadoDelTratamiento(): Promise<string> {
    const respuesta = await pedir(
      DUENA,
      'get',
      `odontologia/tratamientos/${tratamiento.id}`,
    ).expect(200);
    return (respuesta.body as { estado: string }).estado;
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
    [negocio, ajeno] = await ds.getRepository(Negocio).save(
      [duena, otro].map((propietario) => ({
        nombre: 'Consultorio',
        plantilla: Plantilla.ODONTOLOGIA,
        propietarioId: propietario.id,
      })),
    );
    await ds.getRepository(Empleado).save({
      negocioId: negocio.id,
      usuarioId: eva.id,
      paneles: ['agenda', 'tratamientos'],
    });
    consulta = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 30,
      precio: '1500.00',
      negocioId: negocio.id,
    });
    ana = await ds.getRepository(Cliente).save({
      nombre: 'Ana',
      telefono: '+59899123456',
      negocioId: negocio.id,
    });
    tratamiento = await ds.getRepository(Tratamiento).save({
      nombre: 'Ortodoncia',
      sesionesPlanificadas: 2,
      clienteId: ana.id,
    });
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  it('CP-S6-27: un presupuesto de 10000 queda pendiente y con saldo igual al costo total', async () => {
    expect((await ver()).presupuesto).toBeNull();

    const respuesta = await presupuestar(10000).expect(201);

    expect(respuesta.body).toMatchObject({
      paciente: { nombre: 'Ana' },
      tratamiento: { nombre: 'Ortodoncia' },
      presupuesto: {
        montoTotal: '10000.00',
        estado: 'PENDIENTE',
        fecha: HOY,
        saldoPendiente: '10000.00',
        pagos: [],
      },
    });
    const lista = await pedir(DUENA, 'get', 'odontologia/presupuestos');
    expect(lista.body).toMatchObject([
      { presupuesto: { saldoPendiente: '10000.00' } },
    ]);
  });

  it('CP-S6-29 (guardado): 8500,75 se guarda exacto; un costo inválido no se guarda', async () => {
    const invalido = await presupuestar(0).expect(400);
    expect(invalido.body).toMatchObject({ campos: [{ campo: 'montoTotal' }] });

    await presupuestar(8500.75).expect(201);
    expect((await ver()).presupuesto?.montoTotal).toBe('8500.75');
  });

  it('CP-S6-30: un segundo presupuesto se rechaza y el primero no cambia', async () => {
    await presupuestar(10000).expect(201);

    const respuesta = await presupuestar(500).expect(409);

    expect(respuesta.body).toMatchObject({
      message: 'El tratamiento ya tiene un presupuesto',
    });
    expect((await ver()).presupuesto?.montoTotal).toBe('10000.00');
  });

  it('CP-S6-31: sin un tratamiento existente se rechaza', async () => {
    const inexistente = 'dddddddd-0000-4000-8000-000000000000';
    await pedir(
      DUENA,
      'post',
      `odontologia/tratamientos/${inexistente}/presupuesto`,
      { montoTotal: 100 },
    ).expect(404);
  });

  it('CP-S6-32: aceptado, habilita los pagos y ya no cambia el costo total', async () => {
    await presupuestar(10000).expect(201);
    await pagar(100).expect(409);

    const respuesta = await responder('ACEPTADO').expect(200);

    expect(respuesta.body).toMatchObject({
      presupuesto: { estado: 'ACEPTADO' },
    });
    await pagar(100).expect(201);
    await pedir(DUENA, 'patch', ruta(), { montoTotal: 1 }).expect(409);
    await responder('RECHAZADO').expect(409);
    await responder('PENDIENTE').expect(400);
  });

  it('CP-S6-33 y CP-S6-34: rechazado, no admite pagos ni sesiones; con otro monto vuelve a pendiente', async () => {
    await presupuestar(10000).expect(201);
    await responder('RECHAZADO').expect(200);

    await pagar(100).expect(409);
    expect(await movimientos()).toEqual([]);
    const turno = await ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: ana.id,
      servicioId: consulta.id,
      fecha: AYER,
      horaInicio: '10:00',
      horaFin: '10:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
    } as Turno);
    const vincular = () =>
      pedir(
        DUENA,
        'post',
        `odontologia/tratamientos/${tratamiento.id}/sesiones`,
        { turnoId: turno.id },
      );
    await vincular().expect(409);

    const otro = await pedir(DUENA, 'patch', ruta(), { montoTotal: 8000 });
    expect(otro.body).toMatchObject({
      presupuesto: { estado: 'PENDIENTE', montoTotal: '8000.00' },
    });
    await vincular().expect(200);
  });

  it('CP-S6-35: el usuario de otro negocio no cambia el estado', async () => {
    await presupuestar(10000).expect(201);
    const datos = { estado: 'ACEPTADO' };

    await pedir(OTRO, 'post', ruta('/respuesta'), datos).expect(403);
    await pedir(OTRO, 'post', ruta('/respuesta'), datos, ajeno.id).expect(404);
    await pedir(OTRO, 'get', ruta(), undefined, ajeno.id).expect(404);

    expect((await ver()).presupuesto?.estado).toBe('PENDIENTE');
  });

  it('CP-S6-36 y CP-S6-37: los pagos descuentan del saldo, quedan en el historial y crean su ingreso', async () => {
    await aceptado(10000);

    await pagar(3000).expect(201);
    expect(await saldo()).toBe('7000.00');
    await pagar(2000).expect(201);

    expect((await ver()).presupuesto).toMatchObject({
      saldoPendiente: '5000.00',
      pagos: [
        { monto: '3000.00', fecha: HOY, anulado: false },
        { monto: '2000.00', fecha: HOY, anulado: false },
      ],
    });
    const ingreso = {
      tipo: TipoMovimiento.INGRESO,
      fecha: HOY,
      origen: OrigenMovimiento.PAGO_PRESUPUESTO,
      concepto: 'Pago parcial de presupuesto',
    };
    expect(await movimientos()).toMatchObject([
      { ...ingreso, monto: '3000.00' },
      { ...ingreso, monto: '2000.00' },
    ]);
  });

  it('CP-S6-39: un pago de 6000 con saldo 5000 se rechaza; corregido, se registra', async () => {
    await aceptado(5000);

    const respuesta = await pagar(6000).expect(400);

    expect(respuesta.body).toMatchObject({
      campos: [
        { campo: 'monto', mensaje: 'El pago supera el saldo pendiente' },
      ],
    });
    expect(await saldo()).toBe('5000.00');
    expect(await movimientos()).toEqual([]);
    await pagar(5000).expect(201);
    expect(await saldo()).toBe('0.00');
  });

  it('CP-S6-45: de dos pagos simultáneos de 3000 con saldo 5000 se registra uno', async () => {
    await aceptado(5000);

    const respuestas = await Promise.all([pagar(3000), pagar(3000)]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await saldo()).toBe('2000.00');
    expect(await movimientos()).toHaveLength(1);
  });

  it('CP-S6-46: un empleado sin el panel de presupuestos no los ve ni registra pagos', async () => {
    await aceptado(5000);

    await pagar(1000, EVA).expect(403);
    await pedir(EVA, 'get', ruta()).expect(403);
    await pedir(EVA, 'get', 'odontologia/presupuestos').expect(403);
    expect(await saldo()).toBe('5000.00');
    // Con el de tratamientos ve el tratamiento, sin los montos.
    const visto = await pedir(
      EVA,
      'get',
      `odontologia/tratamientos/${tratamiento.id}`,
    ).expect(200);
    expect(JSON.stringify(visto.body)).not.toContain('5000');

    await ds.getRepository(Empleado).update(
      { negocioId: negocio.id },
      {
        paneles: ['presupuestos'],
      },
    );
    await pagar(1000, EVA).expect(201);
  });

  it('CP-S6-50 (presupuestos): con la plantilla Nutrición están bloqueados', async () => {
    await ds
      .getRepository(Negocio)
      .update(negocio.id, { plantilla: Plantilla.NUTRICION });

    await pedir(DUENA, 'get', 'odontologia/presupuestos').expect(403);
    await presupuestar(100).expect(403);
  });

  it('anular un pago corrige el saldo y registra el gasto en finanzas, una sola vez', async () => {
    await aceptado(5000);
    await pagar(5000).expect(201);
    const [pago] = (await ver()).presupuesto!.pagos;
    const anular = () => pedir(DUENA, 'post', ruta(`/pagos/${pago.id}/anular`));

    await anular().expect(200);
    await anular().expect(409);

    expect((await ver()).presupuesto).toMatchObject({
      saldoPendiente: '5000.00',
      pagos: [{ id: pago.id, anulado: true }],
    });
    const [, gasto, ...resto] = await movimientos();
    expect(resto).toEqual([]);
    expect(gasto).toMatchObject({
      tipo: TipoMovimiento.GASTO,
      monto: '5000.00',
      origen: OrigenMovimiento.ANULACION_PAGO,
    });
    // Los movimientos de presupuestos no se editan desde finanzas.
    await pedir(DUENA, 'patch', `finanzas/movimientos/${gasto.id}`, {
      monto: 1,
    }).expect(409);
  });

  it('CP-S6-47 y CP-S6-48 (servidor): finaliza al completar las sesiones y saldar el presupuesto', async () => {
    const REALIZADO = { resultado: ResultadoTurno.REALIZADO };
    await sesion('10:00', REALIZADO);
    await sesion('11:00', REALIZADO);
    expect(await estadoDelTratamiento()).toBe('FINALIZADO');

    await aceptado(1000);
    expect(await estadoDelTratamiento()).toBe('EN_CURSO');
    await pagar(1000).expect(201);
    expect(await estadoDelTratamiento()).toBe('FINALIZADO');
  });

  it('con el presupuesto aceptado, sus sesiones no se cobran desde la agenda', async () => {
    const turno = await sesion('10:00');
    const enAgenda = async (final: string) => {
      const respuesta = await pedir(DUENA, 'get', `turnos${final}`).expect(200);
      return (respuesta.body as { cobroAparte: boolean }[]).map(
        (t) => t.cobroAparte,
      );
    };
    const cobrar = () => pedir(DUENA, 'post', `turnos/${turno.id}/cobro`, {});
    await presupuestar(1000).expect(201);
    expect(await enAgenda(`?fecha=${AYER}`)).toEqual([false]);

    await responder('ACEPTADO').expect(200);

    expect(await enAgenda(`?fecha=${AYER}`)).toEqual([true]);
    expect(await enAgenda('/pendientes-cierre')).toEqual([true]);
    const respuesta = await cobrar().expect(409);
    expect(respuesta.body).toMatchObject({ motivo: 'COBRO_APARTE' });
    expect(await movimientos()).toEqual([]);
  });

  it('informa lo que ya se cobró por los turnos vinculados, sin descontarlo del saldo', async () => {
    const turno = await sesion('10:00');
    await ds.getRepository(Pago).save({
      turnoId: turno.id,
      metodo: MetodoPago.MERCADO_PAGO,
      estado: EstadoPago.APROBADO,
      monto: '1500.00',
    });
    await presupuestar(10000).expect(201);

    expect(await ver()).toMatchObject({
      cobradoEnTurnos: '1500.00',
      presupuesto: { saldoPendiente: '10000.00' },
    });
  });
});
