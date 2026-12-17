import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ConsentimientoInformado } from '../../src/consentimiento/entities/consentimiento-informado.entity';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { ConversacionBot } from '../../src/nucleo/entities/conversacion-bot.entity';
import {
  Canal,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  Plantilla,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import type {
  Boton,
  MensajeSaliente,
} from '../../src/nucleo/mensajeria/canal-mensajeria';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { CanalFalso, SECRETO_TELEGRAM } from '../utils/canal-falso';
import { firmar, MercadoPagoFalso } from '../utils/mercado-pago-falso';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const MANANA = sumarDias(HOY, 1);
const EN_TRES_DIAS = sumarDias(HOY, 3);
const TODO_EL_DIA = [{ inicio: '08:00', fin: '20:00' }];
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
/** Ids de Telegram de las pruebas: el chat privado es el mismo que el usuario. */
const ANA = '111';
const BRUNO = '222';
const CARLA = '333';

/** Fecha y hora de Uruguay dentro de `minutos`. */
function dentroDe(minutos: number): { fecha: string; hora: string } {
  return ahoraEnUruguay(new Date(Date.now() + minutos * 60_000));
}

function botones(mensaje: MensajeSaliente | undefined): Boton[] {
  return (mensaje?.botones ?? []).flat();
}

describe('Bot de Telegram (CU 9)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let canal: CanalFalso;
  let mp: MercadoPagoFalso;
  let negocio: Negocio;
  let consulta: Servicio;
  let limpieza: Servicio;
  let actualizacion = 1000;

  const api = () => request(app.getHttpServer());

  function webhook(cuerpo: object, secreto: string | null = SECRETO_TELEGRAM) {
    const pedido = api().post('/webhooks/telegram');
    if (secreto !== null) {
      pedido.set('X-Telegram-Bot-Api-Secret-Token', secreto);
    }
    return pedido.send(cuerpo);
  }

  const mensajeDe = (chat: string, extra: object) => ({
    message: {
      message_id: actualizacion,
      chat: { id: Number(chat), type: 'private' },
      from: { id: Number(chat), is_bot: false, first_name: 'Cliente' },
      ...extra,
    },
  });

  /** Una notificación de Telegram; devuelve su update_id. */
  async function enviar(cuerpo: object, id = ++actualizacion): Promise<number> {
    await webhook({ update_id: id, ...cuerpo }).expect(200);
    return id;
  }

  const texto = (chat: string, valor: string) =>
    enviar(mensajeDe(chat, { text: valor }));

  const tocar = (chat: string, dato: string) =>
    enviar({
      callback_query: {
        id: `toque-${actualizacion}`,
        from: { id: Number(chat), is_bot: false, first_name: 'Cliente' },
        message: {
          message_id: 1,
          chat: { id: Number(chat), type: 'private' },
        },
        data: dato,
      },
    });

  const contacto = (chat: string, telefono: string, usuario = chat) =>
    enviar(
      mensajeDe(chat, {
        contact: {
          phone_number: telefono,
          first_name: 'Cliente',
          user_id: Number(usuario),
        },
      }),
    );

  const ultimo = (chat: string) => canal.ultimo(chat);

  /** Recorre la reserva hasta el paso indicado (CU 9, pasos 1 a 7). */
  async function reservarHasta(
    chat: string,
    hasta: 'HORARIO' | 'CONSENTIMIENTO' | 'CONTACTO' | 'PAGO' | 'CONFIRMACION',
    opciones: {
      servicio?: Servicio;
      fecha?: string;
      hora?: string;
      nombre?: string;
      telefono?: string;
      pago?: 'MP' | 'EF';
    } = {},
  ): Promise<void> {
    const servicio = opciones.servicio ?? consulta;
    await texto(chat, `/start ${negocio.id}`);
    await tocar(chat, 'menu:reservar');
    await tocar(chat, `srv:${servicio.id}`);
    await tocar(chat, `f:${opciones.fecha ?? MANANA}`);
    if (hasta === 'HORARIO') return;
    await tocar(chat, `h:${opciones.hora ?? '10:00'}`);
    if (hasta === 'CONSENTIMIENTO') return;
    await tocar(chat, 'cons:si');
    await texto(chat, opciones.nombre ?? 'Ana Pérez');
    if (hasta === 'CONTACTO') return;
    await contacto(chat, opciones.telefono ?? '+59899111222');
    if (hasta === 'PAGO' || servicio.precio === null) return;
    await tocar(chat, `pago:${opciones.pago ?? 'EF'}`);
  }

  async function turnosDelNegocio(): Promise<Turno[]> {
    return ds.getRepository(Turno).find({
      where: { negocioId: negocio.id },
      relations: { cliente: true },
      order: { horaInicio: 'ASC' },
    });
  }

  async function guardarTurno(
    cliente: Cliente,
    cuando: { fecha: string; hora: string },
    estado = EstadoTurno.CONFIRMADO,
  ): Promise<Turno> {
    // Una hora de duración, sin pasar de las 23:59 (si no, falla según la hora a la que corre).
    const hora = Number(cuando.hora.slice(0, 2)) + 1;
    const fin =
      hora > 23
        ? '23:59'
        : `${String(hora).padStart(2, '0')}${cuando.hora.slice(2, 5)}`;
    return ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
      fecha: cuando.fecha,
      horaInicio: cuando.hora,
      horaFin: fin > cuando.hora.slice(0, 5) ? fin : '23:59',
      estado,
      canal: Canal.MANUAL,
    });
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const duena = await ds
      .getRepository(Usuario)
      .save({ idIAM: 'iam-bot', nombre: 'Florencia', correo: 'f@x.com' });
    negocio = await ds.getRepository(Negocio).save({
      nombre: 'Consultorio Pérez',
      plantilla: Plantilla.ODONTOLOGIA,
      contacto: '099 000 111',
      horarioDisponible: HORARIO,
      propietarioId: duena.id,
    });
    [consulta, limpieza] = await ds.getRepository(Servicio).save([
      {
        nombre: 'Consulta',
        duracionMin: 30,
        precio: '1500.00',
        negocioId: negocio.id,
      },
      { nombre: 'Limpieza', duracionMin: 60, negocioId: negocio.id },
    ]);
    mp = new MercadoPagoFalso();
    canal = new CanalFalso();
    app = await crearAppDePrueba(ds, undefined, mp, canal);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "conversacion_bot", "consentimiento_informado", "movimiento_financiero", "pago", "turno", "cliente" CASCADE',
    );
    canal.caido = false;
    canal.vaciar();
    mp.activo = true;
  });

  describe('Reserva (RF-31)', () => {
    it('CP-S5-22: al pedir reservar, el bot lista los servicios del negocio', async () => {
      await texto(ANA, `/start ${negocio.id}`);
      expect(ultimo(ANA).texto).toContain('Consultorio Pérez');

      await tocar(ANA, 'menu:reservar');

      expect(ultimo(ANA).texto).toBe('¿Qué servicio querés reservar?');
      expect(botones(ultimo(ANA))).toEqual([
        { texto: 'Consulta (30 min)', dato: `srv:${consulta.id}` },
        { texto: 'Limpieza (60 min)', dato: `srv:${limpieza.id}` },
      ]);
    });

    it('CP-S5-23: muestra únicamente los horarios libres, los mismos que el formulario web', async () => {
      const ana = await ds.getRepository(Cliente).save({
        nombre: 'Ana',
        telefono: '+59899123456',
        negocioId: negocio.id,
      });
      await guardarTurno(ana, { fecha: MANANA, hora: '10:00' });

      await reservarHasta(ANA, 'HORARIO');

      const web = await api()
        .get(`/publico/negocios/${negocio.id}/disponibilidad`)
        .query({ servicioId: consulta.id, fecha: MANANA })
        .expect(200);
      const enElBot = botones(ultimo(ANA))
        .filter((boton) => boton.dato?.startsWith('h:'))
        .map((boton) => boton.texto);
      expect(enElBot).toEqual((web.body as { horarios: string[] }).horarios);
      expect(enElBot).not.toContain('10:00');
      expect(enElBot).not.toContain('10:30');
    });

    it('CP-S5-24 y CP-S5-28: un cliente nuevo reserva; se crean la ficha con su teléfono, el consentimiento y el turno confirmado', async () => {
      await reservarHasta(ANA, 'CONFIRMACION', { telefono: '099 111 222' });

      await tocar(ANA, 'conf:si');

      expect(ultimo(ANA).texto).toMatch(/^¡Listo! Tu turno quedó confirmado/);
      const [turno] = await turnosDelNegocio();
      expect(turno).toMatchObject({
        estado: EstadoTurno.CONFIRMADO,
        canal: Canal.TELEGRAM,
        fecha: MANANA,
        horaInicio: '10:00:00',
        nombreInformado: 'Ana Pérez',
        cliente: {
          nombre: 'Ana Pérez',
          telefono: '+59899111222',
          telegramChatId: ANA,
        },
      });
      const consentimientos = await ds
        .getRepository(ConsentimientoInformado)
        .find({ relations: { politica: true } });
      expect(consentimientos).toEqual([
        expect.objectContaining({
          clienteId: turno.clienteId,
          politica: expect.objectContaining({ version: '1.0' }) as unknown,
          fechaHora: expect.any(Date) as unknown,
        }),
      ]);
    });

    it('CP-S5-25: con el teléfono de un cliente registrado, el turno se vincula a su ficha sin duplicarla', async () => {
      const ana = await ds.getRepository(Cliente).save({
        nombre: 'Ana Rodríguez',
        telefono: '+59899123456',
        negocioId: negocio.id,
      });

      await reservarHasta(ANA, 'CONFIRMACION', {
        nombre: 'Anita',
        telefono: '59899123456',
      });
      await tocar(ANA, 'conf:si');

      expect(await ds.getRepository(Cliente).count()).toBe(1);
      const [turno] = await turnosDelNegocio();
      expect(turno).toMatchObject({
        clienteId: ana.id,
        nombreInformado: 'Anita',
      });
      expect(
        (await ds.getRepository(Cliente).findOneByOrFail({ id: ana.id }))
          .nombre,
      ).toBe('Ana Rodríguez');
    });

    it('CP-S5-27: después del horario presenta la cláusula con su finalidad, antes de pedir el teléfono', async () => {
      await reservarHasta(ANA, 'CONSENTIMIENTO');

      const clausula = ultimo(ANA);
      expect(clausula.texto).toMatch(/cláusula de consentimiento/);
      expect(clausula.texto).toMatch(/finalidad/i);
      expect(clausula.texto).toContain('Consultorio Pérez');
      expect(clausula.pedirContacto).toBeUndefined();
      expect(botones(clausula).map((b) => b.dato)).toEqual([
        'cons:si',
        'cons:no',
      ]);
      expect(canal.de(ANA).some((m) => m.pedirContacto)).toBe(false);
    });

    it('CP-S5-29: si rechaza el consentimiento, la reserva se interrumpe y no se guarda ningún dato', async () => {
      await reservarHasta(ANA, 'CONSENTIMIENTO');

      await tocar(ANA, 'cons:no');

      expect(ultimo(ANA).texto).toMatch(
        /Sin tu consentimiento no podemos tomar la reserva/,
      );
      expect(await ds.getRepository(Cliente).count()).toBe(0);
      expect(await ds.getRepository(Turno).count()).toBe(0);
      expect(await ds.getRepository(ConsentimientoInformado).count()).toBe(0);
      const conversacion = await ds
        .getRepository(ConversacionBot)
        .findOneByOrFail({ chatId: ANA });
      expect(conversacion.datos).toEqual({});
    });

    it('CP-S5-30: sin compartir el contacto, el bot pide el teléfono y no confirma', async () => {
      await reservarHasta(ANA, 'CONTACTO');

      await texto(ANA, 'mi número es 099111222');

      expect(canal.de(ANA).slice(-2)).toEqual([
        expect.objectContaining({
          texto: expect.stringMatching(/necesitamos tu teléfono/) as unknown,
        }),
        expect.objectContaining({ pedirContacto: 'Compartir mi teléfono' }),
      ]);
      expect(await ds.getRepository(Turno).count()).toBe(0);
    });

    it('CP-S5-31: rechaza el contacto de otra persona y no lo vincula con su ficha', async () => {
      const bruno = await ds.getRepository(Cliente).save({
        nombre: 'Bruno',
        telefono: '+59891222333',
        negocioId: negocio.id,
      });
      await reservarHasta(ANA, 'CONTACTO');

      await contacto(ANA, '+59891222333', BRUNO);

      expect(ultimo(ANA)).toMatchObject({
        texto: expect.stringMatching(/Ese contacto no es el tuyo/) as unknown,
        pedirContacto: 'Compartir mi teléfono',
      });
      expect(
        (await ds.getRepository(Cliente).findOneByOrFail({ id: bruno.id }))
          .telegramChatId,
      ).toBeNull();
      const conversacion = await ds
        .getRepository(ConversacionBot)
        .findOneByOrFail({ chatId: ANA });
      expect(conversacion.paso).toBe('CONTACTO');
      expect(conversacion.datos.telefono).toBeUndefined();
    });

    it('CP-S5-32: con un teléfono ya registrado, el bot no muestra datos de la ficha existente', async () => {
      const ana = await ds.getRepository(Cliente).save({
        nombre: 'Ana Rodríguez',
        telefono: '+59899123456',
        negocioId: negocio.id,
        notas: 'Alérgica a la penicilina',
      });
      await guardarTurno(ana, { fecha: EN_TRES_DIAS, hora: '15:00' });

      await reservarHasta(ANA, 'CONFIRMACION', {
        nombre: 'Anita',
        telefono: '+59899123456',
      });
      await tocar(ANA, 'conf:si');

      const todo = canal
        .de(ANA)
        .map((m) => `${m.texto} ${JSON.stringify(m.botones ?? [])}`)
        .join('\n');
      expect(todo).not.toMatch(/Rodríguez|penicilina/);
      // Tampoco menciona su turno anterior (otro día a las 15:00).
      expect(todo).not.toContain(
        `${EN_TRES_DIAS.slice(8, 10)}/${EN_TRES_DIAS.slice(5, 7)} 15:00`,
      );
      expect(ultimo(ANA).texto).toMatch(/^¡Listo!/);
    });

    it('CP-S5-33: si dos clientes confirman el mismo horario a la vez, solo se crea un turno y el otro vuelve a elegir', async () => {
      await reservarHasta(ANA, 'CONFIRMACION', { telefono: '099111222' });
      await reservarHasta(BRUNO, 'CONFIRMACION', {
        nombre: 'Bruno',
        telefono: '091222333',
      });

      await Promise.all([tocar(ANA, 'conf:si'), tocar(BRUNO, 'conf:si')]);

      const turnos = await turnosDelNegocio();
      expect(turnos).toHaveLength(1);
      const perdedor = turnos[0].cliente.telegramChatId === ANA ? BRUNO : ANA;
      const aviso = canal.de(perdedor).slice(-1)[0];
      expect(aviso.texto).toMatch(/Ese horario se ocupó recién/);
      const horas = botones(aviso)
        .filter((b) => b.dato?.startsWith('h:'))
        .map((b) => b.texto);
      expect(horas.length).toBeGreaterThan(0);
      expect(horas).not.toContain('10:00');
    });

    it('CP-S5-34: si otro cliente tomó el horario mientras tanto, notifica el conflicto y muestra los horarios', async () => {
      await reservarHasta(ANA, 'CONFIRMACION');
      const otro = await ds.getRepository(Cliente).save({
        nombre: 'Otro',
        telefono: '+59894555666',
        negocioId: negocio.id,
      });
      await guardarTurno(otro, { fecha: MANANA, hora: '10:00' });

      await tocar(ANA, 'conf:si');

      expect(ultimo(ANA).texto).toMatch(/Ese horario se ocupó recién/);
      expect(botones(ultimo(ANA)).map((b) => b.texto)).not.toContain('10:00');
      expect(await ds.getRepository(Turno).count()).toBe(1);
    });

    it('CP-S5-35: en una fecha sin horarios libres, lo informa y deja elegir otra', async () => {
      const otro = await ds.getRepository(Cliente).save({
        nombre: 'Otro',
        telefono: '+59894555666',
        negocioId: negocio.id,
      });
      await ds.getRepository(Turno).save({
        negocioId: negocio.id,
        clienteId: otro.id,
        servicioId: consulta.id,
        fecha: EN_TRES_DIAS,
        horaInicio: '08:00',
        horaFin: '20:00',
        estado: EstadoTurno.CONFIRMADO,
        canal: Canal.MANUAL,
      });

      await reservarHasta(ANA, 'HORARIO', { fecha: EN_TRES_DIAS });

      const [aviso, fechas] = canal.de(ANA).slice(-2);
      expect(aviso.texto).toMatch(/No quedan horarios disponibles/);
      expect(botones(fechas).some((b) => b.dato?.startsWith('f:'))).toBe(true);
      const conversacion = await ds
        .getRepository(ConversacionBot)
        .findOneByOrFail({ chatId: ANA });
      expect(conversacion.paso).toBe('FECHA');
    });

    it('CP-S5-36: ante un texto que no reconoce, responde con ayuda y las opciones, sin errores', async () => {
      await texto(ANA, `/start ${negocio.id}`);

      await texto(ANA, 'hola, ¿cuánto sale?');

      const [ayuda, opciones] = canal.de(ANA).slice(-2);
      expect(ayuda.texto).toMatch(/No entendí tu mensaje/);
      expect(botones(opciones).map((b) => b.dato)).toEqual([
        'menu:reservar',
        'menu:cancelar',
      ]);
    });

    it('CP-S5-80: un nombre vacío o de más de 100 caracteres se vuelve a pedir', async () => {
      await reservarHasta(ANA, 'CONSENTIMIENTO');
      await tocar(ANA, 'cons:si');

      await texto(ANA, '   ');
      expect(ultimo(ANA).texto).toMatch(/Necesitamos tu nombre/);
      await texto(ANA, 'x'.repeat(101));
      expect(ultimo(ANA).texto).toMatch(/no puede superar los 100 caracteres/);

      const conversacion = await ds
        .getRepository(ConversacionBot)
        .findOneByOrFail({ chatId: ANA });
      expect(conversacion.paso).toBe('NOMBRE');
    });

    it('CP-S5-81: el tope de 3 turnos futuros por teléfono cuenta la web y el bot juntos', async () => {
      const ana = await ds.getRepository(Cliente).save({
        nombre: 'Ana',
        telefono: '+59899111222',
        negocioId: negocio.id,
      });
      for (const hora of ['08:00', '09:00', '11:00']) {
        await ds.getRepository(Turno).save({
          negocioId: negocio.id,
          clienteId: ana.id,
          servicioId: consulta.id,
          fecha: EN_TRES_DIAS,
          horaInicio: hora,
          horaFin: `${hora.slice(0, 2)}:30`,
          estado: EstadoTurno.CONFIRMADO,
          canal: Canal.WEB,
        });
      }

      await reservarHasta(ANA, 'CONFIRMACION');
      await tocar(ANA, 'conf:si');

      expect(ultimo(ANA).texto).toBe(
        'No es posible reservar más turnos en línea con este teléfono. Comunicate con el negocio.',
      );
      expect(await ds.getRepository(Turno).count()).toBe(3);
    });
  });

  describe('Pago (CU 8 desde el bot)', () => {
    it('CP-S5-37: en el paso de pago ofrece pagar en línea o en efectivo', async () => {
      await reservarHasta(ANA, 'PAGO');

      expect(botones(ultimo(ANA))).toEqual([
        { texto: 'En línea con Mercado Pago', dato: 'pago:MP' },
        { texto: 'En efectivo en el negocio', dato: 'pago:EF' },
      ]);
    });

    it('sin precio, el servicio se reserva directamente en efectivo', async () => {
      await reservarHasta(ANA, 'PAGO', { servicio: limpieza });

      expect(ultimo(ANA).texto).toMatch(/Pago: en efectivo en el negocio/);
    });

    it('CP-S5-38: en efectivo, confirma el turno con el pago pendiente', async () => {
      await reservarHasta(ANA, 'CONFIRMACION', { pago: 'EF' });

      await tocar(ANA, 'conf:si');

      const [turno] = await turnosDelNegocio();
      expect(turno.estado).toBe(EstadoTurno.CONFIRMADO);
      expect(
        await ds.getRepository(Pago).findOneByOrFail({ turnoId: turno.id }),
      ).toMatchObject({
        metodo: MetodoPago.EFECTIVO,
        estado: EstadoPago.PENDIENTE,
      });
      expect(ultimo(ANA).texto).toMatch(/Pagás en efectivo en el negocio/);
    });

    async function pagarEnLinea(estado: 'approved' | 'rejected') {
      await reservarHasta(ANA, 'CONFIRMACION', { pago: 'MP' });
      await tocar(ANA, 'conf:si');
      const enlace = botones(ultimo(ANA)).find((b) => b.url);
      const [turno] = await turnosDelNegocio();
      const pago = await ds
        .getRepository(Pago)
        .findOneByOrFail({ turnoId: turno.id });
      mp.pagar('9001', pago.id, estado, 1500);
      await api()
        .post('/webhooks/mercadopago')
        .query({ 'data.id': '9001', type: 'payment' })
        .set('x-request-id', 'pedido-bot')
        .set('x-signature', firmar('9001', 'pedido-bot'))
        .send({ type: 'payment', data: { id: '9001' } })
        .expect(200);
      return { enlace, turno };
    }

    it('CP-S5-39: entrega el enlace de pago y confirma el turno solo cuando el pago se aprueba', async () => {
      const { enlace, turno } = await pagarEnLinea('approved');

      expect(enlace?.url).toMatch(/^https:\/\/www\.mercadopago\.com\.uy\//);
      expect(turno.estado).toBe(EstadoTurno.PENDIENTE_PAGO);
      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
          .estado,
      ).toBe(EstadoTurno.CONFIRMADO);
      expect(ultimo(ANA).texto).toMatch(
        /^¡Pago acreditado! Tu turno quedó confirmado/,
      );
    });

    it('CP-S5-40: con el pago rechazado avisa que no se completó, no confirma el turno y libera el horario', async () => {
      const { turno } = await pagarEnLinea('rejected');

      expect(ultimo(ANA).texto).toMatch(/El pago no se completó/);
      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
          .estado,
      ).toBe(EstadoTurno.PENDIENTE_PAGO);
      const web = await api()
        .get(`/publico/negocios/${negocio.id}/disponibilidad`)
        .query({ servicioId: consulta.id, fecha: MANANA })
        .expect(200);
      expect((web.body as { horarios: string[] }).horarios).toContain('10:00');
    });
  });

  describe('Cancelación por el cliente (CU 9 1s, RF-32, RF-35)', () => {
    async function clienteConChat(
      chat: string,
      nombre: string,
      telefono: string,
    ): Promise<Cliente> {
      return ds.getRepository(Cliente).save({
        nombre,
        telefono,
        negocioId: negocio.id,
        telegramChatId: chat,
      });
    }

    it('CP-S5-41: con más de 23 horas, cancela el turno y libera el horario', async () => {
      const ana = await clienteConChat(ANA, 'Ana', '+59899111222');
      const turno = await guardarTurno(ana, {
        fecha: EN_TRES_DIAS,
        hora: '10:00',
      });

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');
      await tocar(ANA, `ct:${turno.id}`);
      await tocar(ANA, 'cc:si');

      expect(ultimo(ANA).texto).toMatch(/^Listo, cancelamos tu turno/);
      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
          .estado,
      ).toBe(EstadoTurno.CANCELADO);
      const web = await api()
        .get(`/publico/negocios/${negocio.id}/disponibilidad`)
        .query({ servicioId: consulta.id, fecha: EN_TRES_DIAS })
        .expect(200);
      expect((web.body as { horarios: string[] }).horarios).toContain('10:00');
    });

    it('CP-S5-42: el cliente ve solo sus turnos, sin datos de otros clientes', async () => {
      const ana = await clienteConChat(ANA, 'Ana', '+59899111222');
      const bruno = await clienteConChat(BRUNO, 'Bruno', '+59891222333');
      const deAna = await guardarTurno(ana, {
        fecha: EN_TRES_DIAS,
        hora: '10:00',
      });
      await guardarTurno(bruno, { fecha: EN_TRES_DIAS, hora: '12:00' });

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');

      const opciones = botones(ultimo(ANA));
      expect(opciones.map((b) => b.dato)).toEqual([`ct:${deAna.id}`, 'cc:no']);
      expect(JSON.stringify(ultimo(ANA))).not.toMatch(/Bruno|12:00/);
    });

    it('sin el chat vinculado, identifica al cliente por su contacto y lo vincula', async () => {
      const ana = await ds.getRepository(Cliente).save({
        nombre: 'Ana',
        telefono: '+59899111222',
        negocioId: negocio.id,
      });
      const turno = await guardarTurno(ana, {
        fecha: EN_TRES_DIAS,
        hora: '10:00',
      });

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');
      expect(ultimo(ANA).pedirContacto).toBe('Compartir mi teléfono');
      await contacto(ANA, '099 111 222');

      expect(botones(ultimo(ANA)).map((b) => b.dato)).toContain(
        `ct:${turno.id}`,
      );
      expect(
        (await ds.getRepository(Cliente).findOneByOrFail({ id: ana.id }))
          .telegramChatId,
      ).toBe(ANA);
    });

    it('CP-S5-43: sin turnos futuros, informa que no tiene turnos para cancelar', async () => {
      await clienteConChat(ANA, 'Ana', '+59899111222');

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');

      expect(ultimo(ANA).texto).toBe(
        'No tenés turnos próximos para cancelar en Consultorio Pérez.',
      );
    });

    it('CP-S5-44: con un turno dentro de las próximas 10 horas, rechaza la cancelación e informa el límite', async () => {
      const ana = await clienteConChat(ANA, 'Ana', '+59899111222');
      const turno = await guardarTurno(ana, dentroDe(10 * 60));

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');
      await tocar(ANA, `ct:${turno.id}`);

      expect(ultimo(ANA).texto).toBe(
        'Ese turno ya no se puede cancelar por acá: los turnos se cancelan hasta 23 horas antes. Comunicate con el negocio: 099 000 111.',
      );
      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
          .estado,
      ).toBe(EstadoTurno.CONFIRMADO);
    });

    it('con exactamente 23 horas de anticipación todavía se puede cancelar (borde de RF-35)', async () => {
      const ana = await clienteConChat(ANA, 'Ana', '+59899111222');
      const turno = await guardarTurno(ana, dentroDe(23 * 60 + 2));

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');
      await tocar(ANA, `ct:${turno.id}`);
      await tocar(ANA, 'cc:si');

      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: turno.id }))
          .estado,
      ).toBe(EstadoTurno.CANCELADO);
    });

    it('no se puede cancelar el turno de otro cliente aunque se mande su id', async () => {
      await clienteConChat(ANA, 'Ana', '+59899111222');
      const bruno = await clienteConChat(BRUNO, 'Bruno', '+59891222333');
      const deBruno = await guardarTurno(bruno, {
        fecha: EN_TRES_DIAS,
        hora: '12:00',
      });
      const ana = await ds
        .getRepository(Cliente)
        .findOneByOrFail({ telegramChatId: ANA });
      await guardarTurno(ana, { fecha: EN_TRES_DIAS, hora: '10:00' });

      await texto(ANA, `/start ${negocio.id}`);
      await tocar(ANA, 'menu:cancelar');
      await tocar(ANA, `ct:${deBruno.id}`);

      expect(canal.de(ANA).slice(-2)[0].texto).toBe(
        'Esa opción ya no está disponible.',
      );
      expect(
        (await ds.getRepository(Turno).findOneByOrFail({ id: deBruno.id }))
          .estado,
      ).toBe(EstadoTurno.CONFIRMADO);
    });
  });

  describe('Webhook y resiliencia (RNF-11, RNF-27)', () => {
    it('CP-S5-45: una notificación sin el secreto de Telegram se ignora y no ejecuta ninguna acción', async () => {
      const cuerpo = {
        update_id: 1,
        ...mensajeDe(ANA, { text: `/start ${negocio.id}` }),
      };

      await webhook(cuerpo, null).expect(401);
      await webhook(cuerpo, 'otro-secreto').expect(401);

      expect(canal.enviados).toHaveLength(0);
      expect(await ds.getRepository(ConversacionBot).count()).toBe(0);
    });

    it('CP-S5-46: si Telegram reenvía la misma confirmación, se procesa una sola vez', async () => {
      await reservarHasta(ANA, 'CONFIRMACION');
      const confirmacion = {
        callback_query: {
          id: 'toque-repetido',
          from: { id: Number(ANA), is_bot: false, first_name: 'Ana' },
          message: {
            message_id: 1,
            chat: { id: Number(ANA), type: 'private' },
          },
          data: 'conf:si',
        },
      };
      const id = ++actualizacion;

      await enviar(confirmacion, id);
      const enviadosAntes = canal.de(ANA).length;
      await enviar(confirmacion, id);

      expect(await ds.getRepository(Turno).count()).toBe(1);
      expect(canal.de(ANA)).toHaveLength(enviadosAntes);
    });

    it('CP-S5-47: si Telegram no está disponible, se registra el fallo y el resto del sistema sigue funcionando', async () => {
      const errores = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      canal.caido = true;

      await reservarHasta(ANA, 'CONFIRMACION');
      await tocar(ANA, 'conf:si');

      // La reserva se hizo aunque no se pudo avisar por Telegram.
      expect(await ds.getRepository(Turno).count()).toBe(1);
      const registrados = errores.mock.calls.map((llamada) =>
        String(llamada[0]),
      );
      expect(registrados.length).toBeGreaterThan(0);
      for (const registro of registrados) {
        expect(registro).toBe(
          'No se pudo enviar un mensaje por TELEGRAM: El canal de mensajería no está disponible (sendMessage: HTTP 502)',
        );
      }
      await api().get(`/publico/negocios/${negocio.id}`).expect(200);
      errores.mockRestore();
    });

    it('después de que una conversación vence, el cliente puede volver a reservar normalmente', async () => {
      await reservarHasta(ANA, 'HORARIO');
      await ds.query(
        `UPDATE "conversacion_bot" SET "actualizada_en" = now() - interval '31 minutes' WHERE "chat_id" = $1`,
        [ANA],
      );
      await tocar(ANA, 'h:10:00');

      await tocar(ANA, 'menu:reservar');
      expect(ultimo(ANA).texto).toBe('¿Qué servicio querés reservar?');
      await tocar(ANA, `srv:${consulta.id}`);
      expect(ultimo(ANA).texto).toBe('¿Qué día te queda bien?');
    });

    it('una conversación sin actividad por más de 30 minutos vuelve a empezar', async () => {
      await reservarHasta(ANA, 'HORARIO');
      await ds.query(
        `UPDATE "conversacion_bot" SET "actualizada_en" = now() - interval '31 minutes' WHERE "chat_id" = $1`,
        [ANA],
      );

      await tocar(ANA, 'h:10:00');

      const [aviso, menu] = canal.de(ANA).slice(-2);
      expect(aviso.texto).toBe(
        'La conversación anterior venció. Empecemos de nuevo.',
      );
      expect(botones(menu).map((b) => b.dato)).toEqual([
        'menu:reservar',
        'menu:cancelar',
      ]);
    });

    it('un enlace con un negocio inexistente no abre la conversación', async () => {
      await texto(CARLA, '/start 00000000-0000-4000-8000-000000000000');

      expect(ultimo(CARLA).texto).toBe(
        'No encontramos ese negocio. Pedile al negocio que te comparta su enlace de nuevo.',
      );
    });
  });
});
