import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import {
  Canal,
  EstadoMensajeTurno,
  EstadoTurno,
  Plantilla,
  TipoMensajeTurno,
} from '../../src/nucleo/entities/enums';
import { MensajeTurno } from '../../src/nucleo/entities/mensaje-turno.entity';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Notificacion } from '../../src/nucleo/entities/notificacion.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import type { Boton } from '../../src/nucleo/mensajeria/canal-mensajeria';
import { RecordatoriosService } from '../../src/nucleo/mensajeria/recordatorios/recordatorios.service';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { CanalFalso, SECRETO_TELEGRAM } from '../utils/canal-falso';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const EN_TRES_DIAS = sumarDias(HOY, 3);
const EN_CINCO_DIAS = sumarDias(HOY, 5);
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
const IAM_DUENA = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const IAM_EMPLEADA = 'aaaaaaaa-0000-4000-8000-0000000000a2';
const ANA = '111';
const MINUTO = 60_000;

/** Instante de una fecha y hora de Uruguay (UTC−3, sin horario de verano). */
function instante(fecha: string, hora: string): number {
  return Date.parse(`${fecha}T${hora}:00-03:00`);
}

function dentroDe(minutos: number): { fecha: string; hora: string } {
  return ahoraEnUruguay(new Date(Date.now() + minutos * MINUTO));
}

describe('Recordatorios y cancelación por el cliente (CU 10)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let canal: CanalFalso;
  let recordatorios: RecordatoriosService;
  let negocio: Negocio;
  let consulta: Servicio;
  let actualizacion = 5000;

  const api = () => request(app.getHttpServer());
  const auth = (sub = IAM_DUENA) => `Bearer ${firmarToken({ sub })}`;

  async function clienteConChat(
    chat: string | null = ANA,
    telefono = '+59899111222',
  ): Promise<Cliente> {
    return ds.getRepository(Cliente).save({
      nombre: `Cliente ${telefono.slice(-3)}`,
      telefono,
      negocioId: negocio.id,
      telegramChatId: chat,
    });
  }

  /** Turno reservado hace 4 días (antes de cualquier recordatorio). */
  async function turno(
    cliente: Cliente,
    fecha: string,
    hora: string,
    estado = EstadoTurno.CONFIRMADO,
  ): Promise<Turno> {
    const guardado = await ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
      fecha,
      horaInicio: hora,
      horaFin: `${hora.slice(0, 3)}30`,
      estado,
      canal: Canal.TELEGRAM,
    });
    await ds.query(
      `UPDATE "turno" SET "creado_en" = now() - interval '4 days' WHERE "id" = $1`,
      [guardado.id],
    );
    return guardado;
  }

  /** Ejecuta la tarea en el momento del recordatorio (+30 segundos). */
  function ejecutarA(
    fecha: string,
    hora: string,
    anticipacionMin: number,
    desfaseMs = 30_000,
  ) {
    return recordatorios.ejecutar(
      new Date(instante(fecha, hora) - anticipacionMin * MINUTO + desfaseMs),
    );
  }

  const tocar = (chat: string, dato: string) =>
    api()
      .post('/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', SECRETO_TELEGRAM)
      .send({
        update_id: ++actualizacion,
        callback_query: {
          id: `toque-${actualizacion}`,
          from: { id: Number(chat) },
          message: { chat: { id: Number(chat), type: 'private' } },
          data: dato,
        },
      })
      .expect(200);

  const texto = (chat: string, valor: string) =>
    api()
      .post('/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', SECRETO_TELEGRAM)
      .send({
        update_id: ++actualizacion,
        message: {
          chat: { id: Number(chat), type: 'private' },
          from: { id: Number(chat) },
          text: valor,
        },
      })
      .expect(200);

  const botones = (chat: string): Boton[] =>
    (canal.ultimo(chat)?.botones ?? []).flat();

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const [duena] = await ds.getRepository(Usuario).save([
      { idIAM: IAM_DUENA, nombre: 'Florencia', correo: 'flor@x.com' },
      { idIAM: IAM_EMPLEADA, nombre: 'Eva', correo: 'eva@x.com' },
    ]);
    negocio = await ds.getRepository(Negocio).save({
      nombre: 'Consultorio Pérez',
      plantilla: Plantilla.GENERICO,
      contacto: '099 000 111',
      horarioDisponible: HORARIO,
      propietarioId: duena.id,
    });
    consulta = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 30,
      negocioId: negocio.id,
    });
    canal = new CanalFalso();
    app = await crearAppDePrueba(ds, undefined, undefined, canal);
    recordatorios = app.get(RecordatoriosService);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "notificacion", "mensaje_turno", "conversacion_bot", "consentimiento_informado", "pago", "turno", "cliente", "empleado" CASCADE',
    );
    canal.caido = false;
    canal.vaciar();
  });

  describe('Envío (RF-33, RF-34)', () => {
    it('CP-S5-48: al llegar las 24 horas previas, el cliente recibe el recordatorio con la opción de cancelar', async () => {
      const ana = await clienteConChat();
      const t = await turno(ana, EN_TRES_DIAS, '15:00');

      const resumen = await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);

      expect(resumen).toEqual({ enviados: 1, fallidos: 0 });
      expect(canal.ultimo(ANA).texto).toMatch(
        /^Recordatorio: tenés turno de Consulta en Consultorio Pérez el .* a las 15:00\. Si no podés ir, podés cancelarlo hasta las 16:00/,
      );
      expect(botones(ANA)).toEqual([
        { texto: 'Cancelar turno', dato: `rc:${t.id}` },
      ]);
      expect(
        await ds.getRepository(MensajeTurno).findOneByOrFail({ turnoId: t.id }),
      ).toMatchObject({
        tipo: TipoMensajeTurno.RECORDATORIO_24H,
        estado: EstadoMensajeTurno.ENVIADO,
      });
    });

    it('CP-S5-49: al llegar las 2 horas previas, recibe el recordatorio de 2 horas, sin botón de cancelar', async () => {
      const ana = await clienteConChat();
      await turno(ana, EN_TRES_DIAS, '15:00');

      await ejecutarA(EN_TRES_DIAS, '15:00', 2 * 60);

      expect(canal.ultimo(ANA)).toEqual({
        texto:
          'Recordatorio: hoy a las 15:00 tenés turno de Consulta en Consultorio Pérez. Si no podés ir, comunicate con el negocio: 099 000 111.',
      });
    });

    it('antes del momento del recordatorio no se envía nada', async () => {
      const ana = await clienteConChat();
      await turno(ana, EN_TRES_DIAS, '15:00');

      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60, -MINUTO);

      expect(canal.enviados).toHaveLength(0);
    });

    it('un recordatorio atrasado más que la tolerancia ya no se envía', async () => {
      const ana = await clienteConChat();
      await turno(ana, EN_TRES_DIAS, '15:00');

      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60, 16 * MINUTO);

      expect(canal.enviados).toHaveLength(0);
    });

    it('CP-S5-52: un turno reservado después del momento del recordatorio de 24 horas no lo recibe', async () => {
      const ana = await clienteConChat();
      const t = await turno(ana, EN_TRES_DIAS, '15:00');
      // Reservado 10 horas antes del turno.
      await ds.query(`UPDATE "turno" SET "creado_en" = $1 WHERE "id" = $2`, [
        new Date(instante(EN_TRES_DIAS, '15:00') - 10 * 60 * MINUTO),
        t.id,
      ]);

      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60, 0);
      await ejecutarA(EN_TRES_DIAS, '15:00', 2 * 60);

      expect(
        (await ds.getRepository(MensajeTurno).find()).map((m) => m.tipo),
      ).toEqual([TipoMensajeTurno.RECORDATORIO_2H]);
    });

    it('CP-S5-54: 20 turnos a la misma hora reciben sus 20 recordatorios dentro de la ventana de ±5 minutos', async () => {
      for (let i = 0; i < 20; i++) {
        const cliente = await clienteConChat(
          String(1000 + i),
          `+5989900${String(i).padStart(4, '0')}`,
        );
        await turno(cliente, EN_TRES_DIAS, '15:00');
      }
      const comienzo = Date.now();

      const resumen = await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);

      expect(resumen).toEqual({ enviados: 20, fallidos: 0 });
      expect(new Set(canal.enviados.map((e) => e.chatId)).size).toBe(20);
      expect(Date.now() - comienzo).toBeLessThan(5 * MINUTO);
    });

    it('CP-S5-55: si la tarea vuelve a correr en la misma ventana, no repite el recordatorio, ni siquiera en paralelo', async () => {
      const ana = await clienteConChat();
      await turno(ana, EN_TRES_DIAS, '15:00');

      await Promise.all([
        ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60),
        ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60),
      ]);
      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60, 5 * MINUTO);

      expect(canal.de(ANA)).toHaveLength(1);
    });

    it('CP-S5-56: un turno cancelado antes no recibe recordatorios', async () => {
      const ana = await clienteConChat();
      await turno(ana, EN_TRES_DIAS, '15:00', EstadoTurno.CANCELADO);

      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);
      await ejecutarA(EN_TRES_DIAS, '15:00', 2 * 60);

      expect(canal.enviados).toHaveLength(0);
    });

    it('CP-S5-57: al mover el turno, los recordatorios se calculan con el nuevo horario y no con el original', async () => {
      const ana = await clienteConChat();
      const t = await turno(ana, EN_TRES_DIAS, '15:00');

      await api()
        .patch(`/negocios/${negocio.id}/turnos/${t.id}`)
        .set('Authorization', auth())
        .send({ fecha: EN_CINCO_DIAS, horaInicio: '10:00' })
        .expect(200);
      const recordatorios = () =>
        canal.de(ANA).filter((m) => m.texto.startsWith('Recordatorio'));
      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);
      expect(recordatorios()).toHaveLength(0);

      await ejecutarA(EN_CINCO_DIAS, '10:00', 24 * 60);
      expect(recordatorios()).toHaveLength(1);
      expect(canal.ultimo(ANA).texto).toMatch(/a las 10:00\./);
    });

    it('CP-S5-58: un turno con el pago en línea pendiente no recibe recordatorio', async () => {
      const ana = await clienteConChat();
      await turno(ana, EN_TRES_DIAS, '15:00', EstadoTurno.PENDIENTE_PAGO);

      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);

      expect(canal.enviados).toHaveLength(0);
    });

    it('sin Telegram vinculado no se envía ni se registra nada', async () => {
      const sinChat = await clienteConChat(null);
      await turno(sinChat, EN_TRES_DIAS, '15:00');

      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);

      expect(await ds.getRepository(MensajeTurno).count()).toBe(0);
    });

    it('CP-S5-59: si Telegram no está disponible, se registra el fallo, el turno sigue confirmado y el sistema sigue funcionando', async () => {
      const ana = await clienteConChat();
      const t = await turno(ana, EN_TRES_DIAS, '15:00');
      canal.caido = true;

      const resumen = await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);

      expect(resumen).toEqual({ enviados: 0, fallidos: 1 });
      expect(
        await ds.getRepository(MensajeTurno).findOneByOrFail({ turnoId: t.id }),
      ).toMatchObject({ estado: EstadoMensajeTurno.FALLIDO });
      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: t.id })).estado,
      ).toBe(EstadoTurno.CONFIRMADO);
      await api()
        .get(`/negocios/${negocio.id}/turnos?fecha=${EN_TRES_DIAS}`)
        .set('Authorization', auth())
        .expect(200);
    });
  });

  describe('Vinculación de Telegram desde la reserva web (RF-99)', () => {
    const contacto = (chat: string, telefono: string, usuario = chat) =>
      api()
        .post('/webhooks/telegram')
        .set('X-Telegram-Bot-Api-Secret-Token', SECRETO_TELEGRAM)
        .send({
          update_id: ++actualizacion,
          message: {
            chat: { id: Number(chat), type: 'private' },
            from: { id: Number(chat) },
            contact: { phone_number: telefono, user_id: Number(usuario) },
          },
        })
        .expect(200);

    async function reservarPorLaWeb(): Promise<string> {
      const politica = await api()
        .get(`/publico/negocios/${negocio.id}/politica`)
        .expect(200);
      const reserva = await api()
        .post(`/publico/negocios/${negocio.id}/reservas`)
        .send({
          servicioId: consulta.id,
          fecha: EN_TRES_DIAS,
          horaInicio: '15:00',
          nombre: 'Ana',
          telefono: '099 111 222',
          politicaId: (politica.body as { id: string }).id,
          metodoPago: 'EFECTIVO',
        })
        .expect(201);
      return (reserva.body as { reservaId: string }).reservaId;
    }

    it('CP-S5-78: el cliente que reservó por la web vincula su Telegram y recibe el recordatorio de 24 horas', async () => {
      await reservarPorLaWeb();

      await texto(ANA, `/start vin_${negocio.id}`);
      expect(canal.ultimo(ANA).pedirContacto).toBe('Compartir mi teléfono');
      await contacto(ANA, '+59899111222');

      expect(canal.de(ANA).slice(-2)[0].texto).toMatch(
        /^Listo\. Si tenés turnos en Consultorio Pérez con ese teléfono, te vamos a avisar por acá/,
      );
      expect(
        (
          await ds
            .getRepository(Cliente)
            .findOneByOrFail({ telefono: '+59899111222' })
        ).telegramChatId,
      ).toBe(ANA);
      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);
      expect(canal.ultimo(ANA).texto).toMatch(/^Recordatorio: tenés turno/);
    });

    it('con un teléfono sin ficha responde lo mismo y no crea ni vincula ningún cliente (RNF-33)', async () => {
      await texto(ANA, `/start vin_${negocio.id}`);
      await contacto(ANA, '+59899111222');

      expect(canal.de(ANA).slice(-2)[0].texto).toMatch(
        /^Listo\. Si tenés turnos en Consultorio Pérez con ese teléfono/,
      );
      expect(await ds.getRepository(Cliente).count()).toBe(0);
    });

    it('no vincula el contacto de otra persona', async () => {
      await reservarPorLaWeb();

      await texto(ANA, `/start vin_${negocio.id}`);
      await contacto(ANA, '+59899111222', '999');

      expect(canal.ultimo(ANA).texto).toMatch(/Ese contacto no es el tuyo/);
      expect(
        (
          await ds
            .getRepository(Cliente)
            .findOneByOrFail({ telefono: '+59899111222' })
        ).telegramChatId,
      ).toBeNull();
    });
  });

  describe('Cancelación desde el recordatorio (RF-35, RF-36)', () => {
    async function cancelarDesdeRecordatorio(): Promise<Turno> {
      const ana = await clienteConChat();
      const t = await turno(ana, EN_TRES_DIAS, '15:00');
      await ejecutarA(EN_TRES_DIAS, '15:00', 24 * 60);
      await tocar(ANA, `rc:${t.id}`);
      expect(botones(ANA).map((b) => b.dato)).toEqual(['cc:si', 'cc:no']);
      await tocar(ANA, 'cc:si');
      return t;
    }

    it('CP-S5-64: con más de 23 horas, cancela desde el recordatorio, libera el horario y notifica al negocio', async () => {
      const t = await cancelarDesdeRecordatorio();

      expect(canal.ultimo(ANA).texto).toMatch(/^Listo, cancelamos tu turno/);
      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: t.id })).estado,
      ).toBe(EstadoTurno.CANCELADO);
      expect(
        await ds.getRepository(Notificacion).countBy({ turnoId: t.id }),
      ).toBe(1);
    });

    it('CP-S5-65: con el turno a menos de 23 horas (recordatorio de 2 horas), rechaza la cancelación e informa el límite', async () => {
      const ana = await clienteConChat();
      const cuando = dentroDe(100);
      const t = await turno(ana, cuando.fecha, cuando.hora);

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');
      await tocar(ANA, `ct:${t.id}`);
      expect(canal.ultimo(ANA).texto).toMatch(
        /los turnos se cancelan hasta 23 horas antes/,
      );
      await tocar(ANA, `rc:${t.id}`);
      expect(canal.ultimo(ANA).texto).toMatch(
        /los turnos se cancelan hasta 23 horas antes/,
      );

      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: t.id })).estado,
      ).toBe(EstadoTurno.CONFIRMADO);
      expect(await ds.getRepository(Notificacion).count()).toBe(0);
    });

    it('CP-S5-66: el negocio ve la notificación con el cliente, el servicio, la fecha y la hora', async () => {
      await cancelarDesdeRecordatorio();

      const respuesta = await api()
        .get(`/negocios/${negocio.id}/notificaciones`)
        .set('Authorization', auth())
        .expect(200);

      expect(respuesta.body).toMatchObject({
        noLeidas: 1,
        notificaciones: [
          {
            tipo: 'CANCELACION_CLIENTE',
            leida: false,
            turno: {
              cliente: 'Cliente 222',
              servicio: 'Consulta',
              fecha: EN_TRES_DIAS,
              horaInicio: '15:00',
            },
          },
        ],
      });
      await api()
        .post(`/negocios/${negocio.id}/notificaciones/leidas`)
        .set('Authorization', auth())
        .expect(204);
      const despues = await api()
        .get(`/negocios/${negocio.id}/notificaciones`)
        .set('Authorization', auth())
        .expect(200);
      expect(despues.body).toMatchObject({ noLeidas: 0 });
    });

    it('CP-S5-67: pedir de nuevo la cancelación de un turno ya cancelado lo informa y no notifica otra vez', async () => {
      const t = await cancelarDesdeRecordatorio();

      await tocar(ANA, `rc:${t.id}`);

      expect(canal.ultimo(ANA).texto).toBe('Ese turno ya está cancelado.');
      expect(await ds.getRepository(Notificacion).count()).toBe(1);
    });

    it('CP-S5-68: el horario liberado se ofrece como disponible y otro cliente lo puede reservar', async () => {
      await cancelarDesdeRecordatorio();

      const disponibilidad = await api()
        .get(`/publico/negocios/${negocio.id}/disponibilidad`)
        .query({ servicioId: consulta.id, fecha: EN_TRES_DIAS })
        .expect(200);
      expect(
        (disponibilidad.body as { horarios: string[] }).horarios,
      ).toContain('15:00');
      const politica = await api()
        .get(`/publico/negocios/${negocio.id}/politica`)
        .expect(200);
      await api()
        .post(`/publico/negocios/${negocio.id}/reservas`)
        .send({
          servicioId: consulta.id,
          fecha: EN_TRES_DIAS,
          horaInicio: '15:00',
          nombre: 'Bruno',
          telefono: '091 222 333',
          politicaId: (politica.body as { id: string }).id,
          metodoPago: 'EFECTIVO',
        })
        .expect(201);
    });

    it('las notificaciones las ven los empleados con agenda y no los que no la tienen', async () => {
      const eva = await ds
        .getRepository(Usuario)
        .findOneByOrFail({ idIAM: IAM_EMPLEADA });
      await ds.query(
        `INSERT INTO "empleado" ("negocio_id", "usuario_id", "paneles") VALUES ($1, $2, $3)`,
        [negocio.id, eva.id, ['clientes']],
      );
      await api()
        .get(`/negocios/${negocio.id}/notificaciones`)
        .set('Authorization', auth(IAM_EMPLEADA))
        .expect(403);

      await ds.query(`UPDATE "empleado" SET "paneles" = $1`, [['agenda']]);
      await api()
        .get(`/negocios/${negocio.id}/notificaciones`)
        .set('Authorization', auth(IAM_EMPLEADA))
        .expect(200);
    });
  });
});
