import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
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
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const IAM_A = 'aaaaaaaa-0000-4000-8000-0000000000d1';
const IAM_B = 'bbbbbbbb-0000-4000-8000-0000000000d2';

interface Resumen {
  desde: string;
  hasta: string;
  ingresos: string;
  gastos: string;
  balance: string;
  meta: { monto: string; porcentaje: number; cumplida: boolean } | null;
  movimientos: {
    id: string;
    concepto: string;
    monto: string;
    editable: boolean;
  }[];
  estadisticas: {
    clientesAtendidos: number;
    serviciosRealizados: number;
    masDemandados: { servicio: string; cantidad: number }[];
    inasistencias: number;
  };
}

describe('Panel de finanzas: movimientos, metas y estadísticas (CU 12)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocioA: Negocio;
  let negocioB: Negocio;
  let consultaA: Servicio;
  let consultaB: Servicio;
  let clientesA: Cliente[];
  let clienteB: Cliente;

  const api = () => request(app.getHttpServer());
  const auth = (sub = IAM_A) => `Bearer ${firmarToken({ sub })}`;
  const finanzas = (negocio = negocioA) => `/negocios/${negocio.id}/finanzas`;

  const registrar = (datos: Record<string, unknown>) =>
    api()
      .post(`${finanzas()}/movimientos`)
      .set('Authorization', auth())
      .send(datos);

  async function resumen(
    periodo = 'MENSUAL',
    fecha = '2026-11-15',
    negocio = negocioA,
  ) {
    const respuesta = await api()
      .get(`${finanzas(negocio)}/resumen`)
      .query({ periodo, fecha })
      .set('Authorization', auth(negocio === negocioA ? IAM_A : IAM_B))
      .expect(200);
    return respuesta.body as Resumen;
  }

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
    [consultaA, consultaB] = await ds.getRepository(Servicio).save([
      { nombre: 'Consulta', duracionMin: 30, negocioId: negocioA.id },
      { nombre: 'Control', duracionMin: 30, negocioId: negocioB.id },
    ]);
    clientesA = await ds.getRepository(Cliente).save(
      ['+59899000001', '+59899000002'].map((telefono, i) => ({
        nombre: `Cliente ${i + 1}`,
        telefono,
        negocioId: negocioA.id,
      })),
    );
    clienteB = await ds.getRepository(Cliente).save({
      nombre: 'Cliente B',
      telefono: '+59899000009',
      negocioId: negocioB.id,
    });
    app = await crearAppDePrueba(ds);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "meta_financiera", "movimiento_financiero", "pago", "turno" CASCADE',
    );
  });

  it('registra un ingreso y un gasto, y los suma a los totales del período (soporte de CP-S4-43 y CP-S4-44)', async () => {
    await registrar({
      tipo: 'INGRESO',
      monto: 1250.5,
      concepto: 'Consulta',
      fecha: '2026-11-10',
    }).expect(201);
    await registrar({
      tipo: 'GASTO',
      monto: 300,
      concepto: 'Materiales',
      fecha: '2026-11-12',
    }).expect(201);
    // Del mes siguiente: no suma a noviembre.
    await registrar({
      tipo: 'INGRESO',
      monto: 999,
      concepto: 'Otro mes',
      fecha: '2026-12-01',
    }).expect(201);

    const noviembre = await resumen();

    expect(noviembre).toMatchObject({
      desde: '2026-11-01',
      hasta: '2026-11-30',
      ingresos: '1250.50',
      gastos: '300.00',
      balance: '950.50',
    });
    expect(noviembre.movimientos.map((m) => m.concepto)).toEqual([
      'Materiales',
      'Consulta',
    ]);
  });

  it('rechaza montos negativos o no numéricos y movimientos sin concepto o sin fecha, sin guardar nada (soporte de CP-S4-45 a 47)', async () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ monto: -100 }, 'monto'],
      [{ monto: 'mil' }, 'monto'],
      [{ concepto: '  ' }, 'concepto'],
      [{ fecha: undefined }, 'fecha'],
    ];
    for (const [cambio, campo] of casos) {
      const respuesta = await registrar({
        tipo: 'GASTO',
        monto: 100,
        concepto: 'Luz',
        fecha: '2026-11-10',
        ...cambio,
      }).expect(400);
      expect(
        (respuesta.body as { campos: { campo: string }[] }).campos,
      ).toEqual([expect.objectContaining({ campo })]);
    }
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(0);
  });

  it('define metas por período: la mensual se muestra con su progreso, y la semanal y la anual conviven (soporte de CP-S4-49 y CP-S4-50)', async () => {
    for (const [periodo, monto] of [
      ['MENSUAL', 100000],
      ['SEMANAL', 20000],
      ['ANUAL', 1000000],
    ] as const) {
      await api()
        .put(`${finanzas()}/metas/${periodo}`)
        .set('Authorization', auth())
        .send({ monto })
        .expect(200);
    }
    await registrar({
      tipo: 'INGRESO',
      monto: 25000,
      concepto: 'Consultas',
      fecha: '2026-11-10',
    }).expect(201);

    const metas = await api()
      .get(`${finanzas()}/metas`)
      .set('Authorization', auth())
      .expect(200);
    expect(metas.body).toEqual([
      { periodo: 'SEMANAL', monto: '20000.00' },
      { periodo: 'MENSUAL', monto: '100000.00' },
      { periodo: 'ANUAL', monto: '1000000.00' },
    ]);
    expect((await resumen()).meta).toMatchObject({
      monto: '100000.00',
      porcentaje: 25,
      cumplida: false,
    });

    // Definirla de nuevo la reemplaza.
    await api()
      .put(`${finanzas()}/metas/MENSUAL`)
      .set('Authorization', auth())
      .send({ monto: 20000 })
      .expect(200);
    expect((await resumen()).meta).toMatchObject({
      porcentaje: 125,
      cumplida: true,
    });

    await api()
      .put(`${finanzas()}/metas/MENSUAL`)
      .set('Authorization', auth())
      .send({ monto: 0 })
      .expect(400);
  });

  it('los ingresos de pagos de turnos se ven en finanzas pero no se pueden editar ni eliminar', async () => {
    const turno = await ds.getRepository(Turno).save({
      fecha: '2026-11-10',
      horaInicio: '10:00',
      horaFin: '10:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.WEB,
      negocioId: negocioA.id,
      clienteId: clientesA[0].id,
      servicioId: consultaA.id,
    });
    const pago = await ds.getRepository(Pago).save({
      turnoId: turno.id,
      monto: '1500.00',
      metodo: MetodoPago.MERCADO_PAGO,
      estado: EstadoPago.APROBADO,
    });
    const automatico = await ds.getRepository(MovimientoFinanciero).save({
      negocioId: negocioA.id,
      tipo: TipoMovimiento.INGRESO,
      monto: '1500.00',
      concepto: 'Pago en línea',
      fecha: '2026-11-10',
      origen: OrigenMovimiento.PAGO_TURNO,
      pagoId: pago.id,
    });

    const datos = await resumen();
    expect(datos.ingresos).toBe('1500.00');
    expect(datos.movimientos).toEqual([
      expect.objectContaining({ id: automatico.id, editable: false }),
    ]);
    await api()
      .delete(`${finanzas()}/movimientos/${automatico.id}`)
      .set('Authorization', auth())
      .expect(409);
    await api()
      .patch(`${finanzas()}/movimientos/${automatico.id}`)
      .set('Authorization', auth())
      .send({ monto: 1 })
      .expect(409);
  });

  it('edita y elimina movimientos cargados a mano', async () => {
    const creado = await registrar({
      tipo: 'GASTO',
      monto: 100,
      concepto: 'Luz',
      fecha: '2026-11-10',
    }).expect(201);
    const id = (creado.body as { id: string }).id;

    await api()
      .patch(`${finanzas()}/movimientos/${id}`)
      .set('Authorization', auth())
      .send({ monto: 150.25, concepto: 'Luz y agua' })
      .expect(200);
    expect((await resumen()).gastos).toBe('150.25');

    await api()
      .delete(`${finanzas()}/movimientos/${id}`)
      .set('Authorization', auth())
      .expect(204);
    expect((await resumen()).gastos).toBe('0.00');
  });

  it('CP-S4-55: un usuario del negocio B no puede ver ni modificar las finanzas del negocio A', async () => {
    const creado = await registrar({
      tipo: 'INGRESO',
      monto: 500,
      concepto: 'Consulta',
      fecha: '2026-11-10',
    }).expect(201);
    const id = (creado.body as { id: string }).id;

    const respuesta = await api()
      .get(`${finanzas()}/resumen`)
      .query({ periodo: 'MENSUAL', fecha: '2026-11-15' })
      .set('Authorization', auth(IAM_B))
      .expect(403);
    expect(JSON.stringify(respuesta.body)).not.toContain('Consulta');
    // Con la ruta de su negocio, el movimiento de A no existe para B.
    await api()
      .delete(`${finanzas(negocioB)}/movimientos/${id}`)
      .set('Authorization', auth(IAM_B))
      .expect(404);
    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(1);
  });

  it('las estadísticas cuentan los turnos cerrados del período, por la fecha del turno (soporte de CP-S4-62)', async () => {
    const guardar = (
      fecha: string,
      clienteId: string,
      resultado: ResultadoTurno | null,
      estado = EstadoTurno.CONFIRMADO,
    ) =>
      ds.getRepository(Turno).save({
        fecha,
        horaInicio: '10:00',
        horaFin: '10:30',
        estado,
        canal: Canal.MANUAL,
        negocioId: negocioA.id,
        clienteId,
        servicioId: consultaA.id,
        resultado,
      });
    await guardar('2026-11-03', clientesA[0].id, ResultadoTurno.REALIZADO);
    await guardar('2026-11-04', clientesA[0].id, ResultadoTurno.REALIZADO);
    await guardar('2026-11-05', clientesA[1].id, ResultadoTurno.NO_ASISTIO);
    await guardar('2026-11-06', clientesA[1].id, null, EstadoTurno.CANCELADO);
    await guardar('2026-12-02', clientesA[1].id, ResultadoTurno.REALIZADO);

    expect((await resumen()).estadisticas).toEqual({
      clientesAtendidos: 1,
      serviciosRealizados: 2,
      masDemandados: [{ servicio: 'Consulta', cantidad: 2 }],
      inasistencias: 1,
    });
    // Otro período: diciembre.
    expect((await resumen('MENSUAL', '2026-12-10')).estadisticas).toMatchObject(
      {
        clientesAtendidos: 1,
        serviciosRealizados: 1,
        inasistencias: 0,
      },
    );
  });

  it('CP-S4-63: las estadísticas del negocio A cuentan solo sus turnos, aunque B tenga turnos realizados', async () => {
    const base = {
      horaInicio: '10:00',
      horaFin: '10:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      resultado: ResultadoTurno.REALIZADO,
    };
    await ds.getRepository(Turno).save([
      {
        ...base,
        fecha: '2026-11-10',
        negocioId: negocioA.id,
        clienteId: clientesA[0].id,
        servicioId: consultaA.id,
      },
      {
        ...base,
        fecha: '2026-11-10',
        negocioId: negocioB.id,
        clienteId: clienteB.id,
        servicioId: consultaB.id,
      },
      {
        ...base,
        fecha: '2026-11-11',
        negocioId: negocioB.id,
        clienteId: clienteB.id,
        servicioId: consultaB.id,
      },
    ]);

    expect((await resumen()).estadisticas).toMatchObject({
      clientesAtendidos: 1,
      serviciosRealizados: 1,
      masDemandados: [{ servicio: 'Consulta', cantidad: 1 }],
    });
    expect(
      (await resumen('MENSUAL', '2026-11-15', negocioB)).estadisticas
        .serviciosRealizados,
    ).toBe(2);
  });

  it('un período sin datos responde todo en cero, y un período inválido se rechaza', async () => {
    const vacio = await resumen('SEMANAL', '2026-11-29');
    expect(vacio).toMatchObject({
      desde: '2026-11-23',
      hasta: '2026-11-29',
      ingresos: '0.00',
      gastos: '0.00',
      balance: '0.00',
      meta: null,
      movimientos: [],
    });
    await api()
      .get(`${finanzas()}/resumen`)
      .query({ periodo: 'DIARIO' })
      .set('Authorization', auth())
      .expect(400);
  });
});
