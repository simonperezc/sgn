import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import {
  Canal,
  EstadoMensajeTurno,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  Plantilla,
  TipoMensajeTurno,
} from '../../src/nucleo/entities/enums';
import { MensajeTurno } from '../../src/nucleo/entities/mensaje-turno.entity';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Notificacion } from '../../src/nucleo/entities/notificacion.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { CanalFalso, SECRETO_TELEGRAM } from '../utils/canal-falso';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const EN_TRES_DIAS = sumarDias(HOY, 3);
const EN_CUATRO_DIAS = sumarDias(HOY, 4);
const TODO_EL_DIA = [{ inicio: '00:00', fin: '23:59' }];
const HORARIO = Object.fromEntries(
  [
    'lunes',
    'martes',
    'miercoles',
    'jueves',
    'viernes',
    'sabado',
    'domingo',
  ].map((dia) => [dia, TODO_EL_DIA]),
);
const IAM_DUENA = 'aaaaaaaa-0000-4000-8000-0000000000b1';
const ANA = '111';

/**
 * Un momento a menos de 23 horas en el que entra un turno de 30 minutos
 * dentro del día (si no, la prueba dependería de la hora a la que corre).
 */
function dentroDeUnasHoras(): { fecha: string; hora: string } {
  for (const horas of [5, 3, 8, 1]) {
    const momento = ahoraEnUruguay(new Date(Date.now() + horas * 60 * 60_000));
    if (momento.hora >= '00:10' && momento.hora <= '23:00') return momento;
  }
  throw new Error('No se encontró un horario de prueba');
}

interface TurnoRespuesta {
  id: string;
  avisoCliente: EstadoMensajeTurno | null;
}

describe('Avisos al cliente de turnos gestionados por el negocio (RF-98)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let canal: CanalFalso;
  let negocio: Negocio;
  let consulta: Servicio;
  let limpieza: Servicio;
  let actualizacion = 9000;

  const api = () => request(app.getHttpServer());
  const auth = () => `Bearer ${firmarToken({ sub: IAM_DUENA })}`;
  const rutaTurnos = () => `/negocios/${negocio.id}/turnos`;

  async function ana(chat: string | null = ANA): Promise<Cliente> {
    return ds.getRepository(Cliente).save({
      nombre: 'Ana',
      telefono: '+59899111222',
      negocioId: negocio.id,
      telegramChatId: chat,
    });
  }

  async function crearTurno(
    clienteId: string,
    fecha = EN_TRES_DIAS,
    hora = '15:00',
  ): Promise<TurnoRespuesta> {
    const respuesta = await api()
      .post(rutaTurnos())
      .set('Authorization', auth())
      .send({ clienteId, servicioId: consulta.id, fecha, horaInicio: hora })
      .expect(201);
    return respuesta.body as TurnoRespuesta;
  }

  function editar(turnoId: string, datos: object) {
    return api()
      .patch(`${rutaTurnos()}/${turnoId}`)
      .set('Authorization', auth())
      .send(datos)
      .expect(200);
  }

  const tocar = (dato: string) =>
    api()
      .post('/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', SECRETO_TELEGRAM)
      .send({
        update_id: ++actualizacion,
        callback_query: {
          id: `toque-${actualizacion}`,
          from: { id: Number(ANA) },
          message: { chat: { id: Number(ANA), type: 'private' } },
          data: dato,
        },
      })
      .expect(200);

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const duena = await ds
      .getRepository(Usuario)
      .save({ idIAM: IAM_DUENA, nombre: 'Flor', correo: 'flor@x.com' });
    negocio = await ds.getRepository(Negocio).save({
      nombre: 'Consultorio Pérez',
      plantilla: Plantilla.GENERICO,
      horarioDisponible: HORARIO,
      propietarioId: duena.id,
    });
    [consulta, limpieza] = await ds.getRepository(Servicio).save([
      { nombre: 'Consulta', duracionMin: 30, negocioId: negocio.id },
      { nombre: 'Limpieza', duracionMin: 60, negocioId: negocio.id },
    ]);
    canal = new CanalFalso();
    app = await crearAppDePrueba(ds, undefined, undefined, canal);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "notificacion", "mensaje_turno", "conversacion_bot", "pago", "turno", "cliente" CASCADE',
    );
    canal.caido = false;
    canal.vaciar();
  });

  it('CP-S5-71: al crear un turno manual, el cliente con Telegram recibe el aviso con el servicio, la fecha y la hora', async () => {
    const cliente = await ana();

    const turno = await crearTurno(cliente.id);

    expect(canal.ultimo(ANA).texto).toMatch(
      /^Consultorio Pérez te agendó un turno: Consulta el .* a las 15:00\./,
    );
    expect(turno.avisoCliente).toBe(EstadoMensajeTurno.ENVIADO);
  });

  it('CP-S5-72: sin Telegram vinculado, el turno se crea y la agenda lo indica', async () => {
    const cliente = await ana(null);

    const turno = await crearTurno(cliente.id);

    expect(canal.enviados).toHaveLength(0);
    expect(turno.avisoCliente).toBe(EstadoMensajeTurno.SIN_CANAL);
    const agenda = await api()
      .get(`${rutaTurnos()}?fecha=${EN_TRES_DIAS}`)
      .set('Authorization', auth())
      .expect(200);
    expect(agenda.body).toEqual([
      expect.objectContaining({
        id: turno.id,
        avisoCliente: EstadoMensajeTurno.SIN_CANAL,
      }),
    ]);
  });

  it('CP-S5-73: al cambiar la fecha y la hora, el cliente recibe el turno actualizado con la opción de cancelarlo', async () => {
    const cliente = await ana();
    const turno = await crearTurno(cliente.id);

    await editar(turno.id, { fecha: EN_CUATRO_DIAS, horaInicio: '10:00' });

    const aviso = canal.ultimo(ANA);
    expect(aviso.texto).toMatch(
      /^Consultorio Pérez cambió tu turno\. Ahora es: Consulta el .* a las 10:00\./,
    );
    expect(aviso.botones).toEqual([
      [{ texto: 'Cancelar turno', dato: `rc:${turno.id}` }],
    ]);
  });

  it('un cambio de servicio también se avisa', async () => {
    const cliente = await ana();
    const turno = await crearTurno(cliente.id);

    await editar(turno.id, { servicioId: limpieza.id });

    expect(canal.ultimo(ANA).texto).toMatch(/Ahora es: Limpieza/);
  });

  it('CP-S5-74: si no cambian la fecha, la hora ni el servicio, no se envía ningún mensaje', async () => {
    const cliente = await ana();
    const turno = await crearTurno(cliente.id);
    canal.vaciar();

    await editar(turno.id, { notaCliente: 'Traer estudios' });

    expect(canal.enviados).toHaveLength(0);
    expect(
      (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
        .cambiadoPorNegocio,
    ).toBe(false);
  });

  it('CP-S5-75: si el negocio movió el turno a menos de 23 horas, el cliente puede cancelarlo desde el aviso', async () => {
    const cliente = await ana();
    const turno = await crearTurno(cliente.id);
    const pronto = dentroDeUnasHoras();

    await editar(turno.id, { fecha: pronto.fecha, horaInicio: pronto.hora });
    await tocar(`rc:${turno.id}`);
    expect(canal.ultimo(ANA).texto).toMatch(/^¿Cancelás tu turno/);
    await tocar('cc:si');

    expect(canal.ultimo(ANA).texto).toMatch(/^Listo, cancelamos tu turno/);
    expect(
      (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id })).estado,
    ).toBe(EstadoTurno.CANCELADO);
    expect(await ds.getRepository(Notificacion).count()).toBe(1);
  });

  it('sin cambios del negocio, un turno a menos de 23 horas sigue sin poder cancelarse por el bot', async () => {
    const cliente = await ana();
    const pronto = dentroDeUnasHoras();
    const turno = await crearTurno(cliente.id, pronto.fecha, pronto.hora);

    await tocar(`rc:${turno.id}`);

    expect(canal.ultimo(ANA).texto).toMatch(
      /los turnos se cancelan hasta 23 horas antes/,
    );
  });

  it('CP-S5-76: al cancelar el turno desde la agenda, el cliente recibe el aviso', async () => {
    const cliente = await ana();
    const turno = await crearTurno(cliente.id);

    const respuesta = await api()
      .post(`${rutaTurnos()}/${turno.id}/cancelar`)
      .set('Authorization', auth())
      .expect(200);

    expect(canal.ultimo(ANA).texto).toMatch(
      /^Consultorio Pérez canceló tu turno de Consulta el .* a las 15:00\.$/,
    );
    expect((respuesta.body as TurnoRespuesta).avisoCliente).toBe(
      EstadoMensajeTurno.ENVIADO,
    );
  });

  it('al cancelar un turno ya pagado, el aviso dice que el negocio va a devolver el dinero', async () => {
    const cliente = await ana();
    const turno = await crearTurno(cliente.id);
    await ds.getRepository(Pago).save({
      turnoId: turno.id,
      monto: '1500.00',
      metodo: MetodoPago.MERCADO_PAGO,
      estado: EstadoPago.APROBADO,
    });

    await api()
      .post(`${rutaTurnos()}/${turno.id}/cancelar`)
      .set('Authorization', auth())
      .expect(200);

    expect(canal.ultimo(ANA).texto).toMatch(
      /el negocio se va a comunicar con vos para devolverte el dinero/,
    );
  });

  it('CP-S5-77: si Telegram no está disponible, el turno se crea, el fallo se registra sin detalles técnicos y la agenda lo indica', async () => {
    const errores = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const cliente = await ana();
    canal.caido = true;

    const turno = await crearTurno(cliente.id);

    expect(turno.avisoCliente).toBe(EstadoMensajeTurno.FALLIDO);
    expect(await ds.getRepository(Turno).countBy({ id: turno.id })).toBe(1);
    expect(errores).toHaveBeenCalledWith(
      'No se pudo enviar un aviso por TELEGRAM: El canal de mensajería no está disponible (sendMessage: HTTP 502)',
    );
    expect(
      await ds
        .getRepository(MensajeTurno)
        .findOneByOrFail({ turnoId: turno.id }),
    ).toMatchObject({
      tipo: TipoMensajeTurno.CONFIRMACION,
      estado: EstadoMensajeTurno.FALLIDO,
    });
    errores.mockRestore();
  });

  it('una reserva por la web o el bot no genera estos avisos: solo lo que hace el negocio', async () => {
    const cliente = await ana();
    await ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
      fecha: EN_TRES_DIAS,
      horaInicio: '09:00',
      horaFin: '09:30',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.WEB,
    });

    const agenda = await api()
      .get(`${rutaTurnos()}?fecha=${EN_TRES_DIAS}`)
      .set('Authorization', auth())
      .expect(200);

    expect(canal.enviados).toHaveLength(0);
    expect(agenda.body).toEqual([
      expect.objectContaining({ avisoCliente: null }),
    ]);
  });
});
