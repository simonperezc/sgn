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

const EN_TRES_DIAS = sumarDias(ahoraEnUruguay().fecha, 3);
const IAM_DUENA = 'aaaaaaaa-0000-4000-8000-0000000000c1';
const IAM_OTRO = 'aaaaaaaa-0000-4000-8000-0000000000c2';

describe('Devolución del pago de un turno cancelado (RF-100)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocio: Negocio;
  let otroNegocio: Negocio;
  let consulta: Servicio;
  let cliente: Cliente;

  const api = () => request(app.getHttpServer());
  const auth = (sub = IAM_DUENA) => `Bearer ${firmarToken({ sub })}`;
  const ruta = (turnoId: string, n = negocio) =>
    `/negocios/${n.id}/turnos/${turnoId}`;

  /** Turno pagado en línea, con su ingreso, como lo deja el webhook. */
  async function turnoPagado(conIngreso = true): Promise<Turno> {
    const turno = await ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
      fecha: EN_TRES_DIAS,
      horaInicio: '15:00',
      horaFin: '15:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.WEB,
    });
    const pago = await ds.getRepository(Pago).save({
      turnoId: turno.id,
      monto: '1500.00',
      metodo: MetodoPago.MERCADO_PAGO,
      estado: EstadoPago.APROBADO,
    });
    if (conIngreso) {
      await ds.getRepository(MovimientoFinanciero).save({
        negocioId: negocio.id,
        tipo: TipoMovimiento.INGRESO,
        monto: '1500.00',
        concepto: 'Pago en línea: Consulta',
        fecha: ahoraEnUruguay().fecha,
        origen: OrigenMovimiento.PAGO_TURNO,
        pagoId: pago.id,
      });
    }
    return turno;
  }

  const cancelar = (turnoId: string) =>
    api()
      .post(`${ruta(turnoId)}/cancelar`)
      .set('Authorization', auth())
      .expect(200);

  const devolver = (turnoId: string, n = negocio, sub = IAM_DUENA) =>
    api()
      .post(`${ruta(turnoId, n)}/devolucion`)
      .set('Authorization', auth(sub));

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const [duena, otro] = await ds.getRepository(Usuario).save([
      { idIAM: IAM_DUENA, nombre: 'Flor', correo: 'flor@x.com' },
      { idIAM: IAM_OTRO, nombre: 'Otro', correo: 'otro@x.com' },
    ]);
    [negocio, otroNegocio] = await ds.getRepository(Negocio).save([
      {
        nombre: 'Consultorio',
        plantilla: Plantilla.GENERICO,
        propietarioId: duena.id,
      },
      { nombre: 'Otro', plantilla: Plantilla.GENERICO, propietarioId: otro.id },
    ]);
    consulta = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 30,
      precio: '1500.00',
      negocioId: negocio.id,
    });
    app = await crearAppDePrueba(ds);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "mensaje_turno", "movimiento_financiero", "pago", "turno", "cliente" CASCADE',
    );
    cliente = await ds.getRepository(Cliente).save({
      nombre: 'Ana',
      telefono: '+59899111222',
      negocioId: negocio.id,
    });
  });

  it('CP-S5-79: el turno pagado y cancelado queda como pago a devolver; al registrar la devolución el pago queda devuelto y se crea el gasto', async () => {
    const turno = await turnoPagado();
    const cancelado = await cancelar(turno.id);
    expect(cancelado.body).toMatchObject({
      estado: EstadoTurno.CANCELADO,
      pago: { estado: EstadoPago.APROBADO },
    });

    const respuesta = await devolver(turno.id).expect(200);

    expect(respuesta.body).toMatchObject({
      pago: { metodo: MetodoPago.MERCADO_PAGO, estado: EstadoPago.DEVUELTO },
    });
    const movimientos = await ds
      .getRepository(MovimientoFinanciero)
      .find({ order: { tipo: 'ASC' } });
    expect(movimientos).toEqual([
      expect.objectContaining({ tipo: TipoMovimiento.INGRESO }),
      expect.objectContaining({
        tipo: TipoMovimiento.GASTO,
        monto: '1500.00',
        origen: OrigenMovimiento.DEVOLUCION,
        concepto: `Devolución: Consulta (${EN_TRES_DIAS} 15:00)`,
      }),
    ]);
  });

  it('no se registra dos veces', async () => {
    const turno = await turnoPagado();
    await cancelar(turno.id);
    await devolver(turno.id).expect(200);

    const respuesta = await devolver(turno.id).expect(409);

    expect(respuesta.body).toMatchObject({
      message: 'La devolución ya está registrada.',
    });
    expect(
      await ds
        .getRepository(MovimientoFinanciero)
        .countBy({ tipo: TipoMovimiento.GASTO }),
    ).toBe(1);
  });

  it('un pago aprobado tarde (sin ingreso) solo se marca devuelto, sin gasto', async () => {
    const turno = await turnoPagado(false);
    await ds
      .getRepository(Turno)
      .update(turno.id, { estado: EstadoTurno.CANCELADO });

    await devolver(turno.id).expect(200);

    expect(await ds.getRepository(MovimientoFinanciero).count()).toBe(0);
    expect(
      (await ds.getRepository(Pago).findOneByOrFail({ turnoId: turno.id }))
        .estado,
    ).toBe(EstadoPago.DEVUELTO);
  });

  it('un turno vigente o sin pago aprobado no tiene nada que devolver', async () => {
    const turno = await turnoPagado();

    await devolver(turno.id).expect(409);

    expect(
      (await ds.getRepository(Pago).findOneByOrFail({ turnoId: turno.id }))
        .estado,
    ).toBe(EstadoPago.APROBADO);
  });

  it('el gasto de la devolución no se puede editar ni borrar desde finanzas', async () => {
    const turno = await turnoPagado();
    await cancelar(turno.id);
    await devolver(turno.id).expect(200);
    const gasto = await ds
      .getRepository(MovimientoFinanciero)
      .findOneByOrFail({ origen: OrigenMovimiento.DEVOLUCION });

    await api()
      .delete(`/negocios/${negocio.id}/finanzas/movimientos/${gasto.id}`)
      .set('Authorization', auth())
      .expect(409);
  });

  it('un turno de otro negocio responde como inexistente (RNF-7)', async () => {
    const turno = await turnoPagado();
    await cancelar(turno.id);

    await devolver(turno.id, otroNegocio, IAM_OTRO).expect(404);
  });
});
