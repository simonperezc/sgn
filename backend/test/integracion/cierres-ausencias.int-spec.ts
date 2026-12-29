import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import {
  ahoraEnUruguay,
  aHora,
  aMinutos,
} from '../../src/nucleo/agenda/disponibilidad';
import { AusenciaProfesional } from '../../src/nucleo/entities/ausencia-profesional.entity';
import { CierreNegocio } from '../../src/nucleo/entities/cierre-negocio.entity';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import {
  Canal,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  Plantilla,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { marcarComoProfesional } from '../../src/nucleo/profesionales/alta-profesional';
import { OPCIONES_LIMITE } from '../../src/nucleo/reservas/limite-peticiones';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { CanalFalso, SECRETO_TELEGRAM } from '../utils/canal-falso';
import { profesionalDelDueno } from '../utils/dueno-atiende';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const FECHA = sumarDias(HOY, 7);
const HORARIO = Object.fromEntries(
  [
    'lunes',
    'martes',
    'miercoles',
    'jueves',
    'viernes',
    'sabado',
    'domingo',
  ].map((dia) => [dia, [{ inicio: '09:00', fin: '18:00' }]]),
);
const DUENA = 'aaaaaaaa-0000-4000-8000-000000000401';
const EVA = 'cccccccc-0000-4000-8000-000000000403';

describe('Cierres y ausencias (CU 25, RF-106)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let canal: CanalFalso;
  let negocio: Negocio;
  let consulta: Servicio;
  let flor: Profesional;
  let eva: Profesional;
  let secuencia = 0;

  const api = () => request(app.getHttpServer());
  const pedir = (
    metodo: 'get' | 'post' | 'patch' | 'delete',
    ruta: string,
    datos?: object,
    sub = DUENA,
  ) =>
    api()
      [metodo](`/negocios/${negocio.id}/${ruta}`)
      .set('Authorization', `Bearer ${firmarToken({ sub })}`)
      .send(datos);
  const cerrar = (desde: string, hasta = desde) =>
    pedir('post', 'bloqueos/cierres', { desde, hasta });
  const ausentar = (profesional: Profesional, extra: object = {}) =>
    pedir('post', 'bloqueos/ausencias', {
      profesionalId: profesional.id,
      desde: FECHA,
      hasta: FECHA,
      ...extra,
    });

  async function horarios(fecha = FECHA, profesional?: Profesional) {
    const respuesta = await api()
      .get(`/publico/negocios/${negocio.id}/disponibilidad`)
      .query({
        servicioId: consulta.id,
        fecha,
        ...(profesional ? { profesionalId: profesional.id } : {}),
      })
      .expect(200);
    return respuesta.body as { atiende: boolean; horarios: string[] };
  }

  async function aResolver(sub = DUENA) {
    const respuesta = await pedir(
      'get',
      'turnos/a-resolver',
      undefined,
      sub,
    ).expect(200);
    return respuesta.body as { id: string; motivo: string }[];
  }

  async function guardarTurno(
    profesional: Profesional,
    hora: string,
    fecha = FECHA,
  ): Promise<Turno> {
    const cliente = await ds.getRepository(Cliente).save({
      nombre: `Cliente ${++secuencia}`,
      telefono: `+5989${String(secuencia).padStart(7, '0')}`,
      negocioId: negocio.id,
      telegramChatId: String(8000 + secuencia),
    });
    return ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
      profesionalId: profesional.id,
      fecha,
      horaInicio: hora,
      horaFin: aHora(aMinutos(hora) + 60),
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
    });
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    canal = new CanalFalso();
    app = await crearAppDePrueba(
      ds,
      { ...OPCIONES_LIMITE, skipIf: () => true },
      undefined,
      canal,
    );
  });

  /** Florencia (dueña) y Eva (empleada con agenda), de 09:00 a 18:00. */
  beforeEach(async () => {
    await ds.query('TRUNCATE "usuario", "conversacion_bot" CASCADE');
    canal.vaciar();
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
    consulta = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 60,
      precio: '1500.00',
      negocioId: negocio.id,
    });
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  it('CP-S6-88: durante un cierre no se ofrece ningún horario, en la web ni en el bot', async () => {
    const manana = sumarDias(HOY, 1);
    const finDelCierre = sumarDias(HOY, 7);

    await cerrar(manana, finDelCierre).expect(201);

    for (let i = 1; i <= 7; i++) {
      expect(await horarios(sumarDias(HOY, i))).toMatchObject({
        atiende: false,
        horarios: [],
      });
    }
    expect((await horarios(sumarDias(HOY, 8))).horarios).toHaveLength(9);

    const chat = { id: 7100, type: 'private' };
    const from = { id: 7100, is_bot: false, first_name: 'Ana' };
    const alBot = (cuerpo: object) =>
      api()
        .post('/webhooks/telegram')
        .set('X-Telegram-Bot-Api-Secret-Token', SECRETO_TELEGRAM)
        .send({ update_id: ++secuencia + 7000, ...cuerpo })
        .expect(200);
    await alBot({
      message: { message_id: 1, chat, from, text: `/start ${negocio.id}` },
    });
    for (const data of ['menu:reservar', `srv:${consulta.id}`, 'prof:todos']) {
      await alBot({
        callback_query: {
          id: data,
          from,
          message: { message_id: 1, chat },
          data,
        },
      });
    }
    const dias = (canal.ultimo('7100').botones ?? [])
      .flat()
      .map((boton) => boton.dato);
    expect(dias).not.toContain(`f:${manana}`);
    expect(dias).not.toContain(`f:${finDelCierre}`);
    expect(dias).toContain(`f:${sumarDias(HOY, 8)}`);

    // Tampoco se puede agendar a mano, y se explica por qué.
    const turno = await guardarTurno(flor, '10:00', sumarDias(HOY, 9));
    const movido = await pedir('patch', `turnos/${turno.id}`, {
      fecha: finDelCierre,
    }).expect(409);
    expect(movido.body).toMatchObject({ motivo: 'CERRADO', sugerencias: [] });
  });

  it('CP-S6-89: con un profesional ausente, ese día se ofrecen solo los horarios del otro', async () => {
    await guardarTurno(flor, '10:00');

    await ausentar(eva).expect(201);

    const { horarios: libres } = await horarios();
    expect(libres).toHaveLength(8);
    expect(libres).not.toContain('10:00');
    expect(await horarios(FECHA, eva)).toMatchObject({ atiende: false });
    expect((await horarios(sumarDias(FECHA, 1), eva)).atiende).toBe(true);
  });

  it('CP-S6-90: una ausencia por horas saca solo los horarios que se superponen con la franja', async () => {
    await ausentar(eva, { horaInicio: '14:00', horaFin: '16:00' }).expect(201);

    expect((await horarios(FECHA, eva)).horarios).toEqual([
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '16:00',
      '17:00',
    ]);
  });

  it('CP-S6-91 (servidor): la ausencia se guarda y los turnos afectados figuran en "Turnos a resolver"', async () => {
    const uno = await guardarTurno(eva, '10:00');
    const otro = await guardarTurno(eva, '15:00');
    await guardarTurno(flor, '10:00');
    await guardarTurno(eva, '10:00', sumarDias(FECHA, 1));

    await ausentar(eva).expect(201);

    expect(await aResolver()).toMatchObject([
      { id: uno.id, motivo: 'AUSENCIA' },
      { id: otro.id, motivo: 'AUSENCIA' },
    ]);
    // Eva, que atiende, ve los suyos; los turnos siguen confirmados.
    expect(await aResolver(EVA)).toHaveLength(2);
    expect(
      await ds.getRepository(Turno).findOneBy({ id: uno.id }),
    ).toMatchObject({ estado: EstadoTurno.CONFIRMADO });

    // Al moverlo a un día libre sale de la lista.
    await pedir('patch', `turnos/${uno.id}`, {
      fecha: sumarDias(FECHA, 2),
    }).expect(200);
    expect((await aResolver()).map((turno) => turno.id)).toEqual([otro.id]);
  });

  it('una ausencia por horas afecta solo a los turnos que se superponen', async () => {
    await guardarTurno(eva, '13:00');
    const adentro = await guardarTurno(eva, '15:30');
    await guardarTurno(eva, '16:30');

    await ausentar(eva, { horaInicio: '14:00', horaFin: '16:00' }).expect(201);

    expect((await aResolver()).map((turno) => turno.id)).toEqual([adentro.id]);
  });

  it('CP-S6-92: un período invertido o pasado se rechaza y no se guarda', async () => {
    const ayer = sumarDias(HOY, -1);
    for (const [desde, hasta, mensaje] of [
      [FECHA, sumarDias(FECHA, -1), 'anterior'],
      [sumarDias(HOY, -3), ayer, 'ya pasó'],
    ]) {
      const cierre = await cerrar(desde, hasta).expect(400);
      expect(JSON.stringify(cierre.body)).toContain(mensaje);
      const ausencia = await ausentar(eva, { desde, hasta }).expect(400);
      expect(JSON.stringify(ausencia.body)).toContain(mensaje);
    }

    expect(await ds.getRepository(CierreNegocio).count()).toBe(0);
    expect(await ds.getRepository(AusenciaProfesional).count()).toBe(0);
  });

  it('CP-S6-93: al eliminar la ausencia, los horarios vuelven y los turnos salen de la lista', async () => {
    await guardarTurno(eva, '10:00');
    const creada = await ausentar(eva).expect(201);
    expect(await aResolver()).toHaveLength(1);

    const { id } = creada.body as { id: string };
    await pedir('delete', `bloqueos/ausencias/${id}`).expect(204);

    expect(await aResolver()).toEqual([]);
    expect((await horarios(FECHA, eva)).horarios).toHaveLength(8);
    await pedir('delete', `bloqueos/ausencias/${id}`).expect(404);
  });

  it('CP-S6-94: cancelar todos cancela y avisa cada turno; el pagado queda a devolver', async () => {
    const pagado = await guardarTurno(flor, '10:00');
    const comun = await guardarTurno(eva, '11:00');
    const ajeno = await guardarTurno(eva, '11:00', sumarDias(FECHA, 1));
    await ds.getRepository(Pago).save({
      turnoId: pagado.id,
      metodo: MetodoPago.MERCADO_PAGO,
      estado: EstadoPago.APROBADO,
      monto: '1500.00',
    });
    await cerrar(FECHA).expect(201);
    canal.vaciar();

    const respuesta = await pedir('post', 'turnos/a-resolver/cancelar', {
      turnoIds: [pagado.id, comun.id, ajeno.id],
    }).expect(200);

    expect(respuesta.body).toEqual({
      resueltos: [pagado.id, comun.id],
      sinResolver: [{ id: ajeno.id, motivo: 'El turno ya no está afectado' }],
    });
    const estados = await ds.getRepository(Turno).find();
    const estado = (id: string) => estados.find((t) => t.id === id)?.estado;
    expect(estado(pagado.id)).toBe(EstadoTurno.CANCELADO);
    expect(estado(comun.id)).toBe(EstadoTurno.CANCELADO);
    expect(estado(ajeno.id)).toBe(EstadoTurno.CONFIRMADO);
    expect(canal.enviados.map((e) => e.mensaje.texto)).toEqual([
      expect.stringMatching(/canceló tu turno.*devolverte el dinero/),
      expect.stringContaining('canceló tu turno'),
    ]);
    // Sin tocar el pago: cancelado con pago aprobado es "pago a devolver".
    expect(
      await ds.getRepository(Pago).findOneBy({ turnoId: pagado.id }),
    ).toMatchObject({ estado: EstadoPago.APROBADO });
    expect(await aResolver()).toEqual([]);
  });

  it('CP-S6-60: un empleado no puede modificar profesionales, horarios ni cierres', async () => {
    const cierre = await cerrar(FECHA).expect(201);
    const { id } = cierre.body as { id: string };
    await ds
      .getRepository(Empleado)
      .update({ negocioId: negocio.id }, { paneles: ['agenda', 'servicios'] });
    const horario = { lunes: [{ inicio: '09:00', fin: '10:00' }] };

    for (const [metodo, ruta, datos] of [
      ['patch', `profesionales/${eva.id}`, { nombreVisible: 'Dra.' }],
      ['patch', `profesionales/${eva.id}`, { horario }],
      [
        'patch',
        `servicios/${consulta.id}`,
        { tipoHorario: 'SEMANAL', horario },
      ],
      ['get', 'bloqueos', undefined],
      ['post', 'bloqueos/cierres', { desde: FECHA, hasta: FECHA }],
      [
        'post',
        'bloqueos/ausencias',
        { profesionalId: eva.id, desde: FECHA, hasta: FECHA },
      ],
      ['delete', `bloqueos/cierres/${id}`, undefined],
    ] as const) {
      await pedir(metodo, ruta, datos, EVA).expect(403);
    }

    expect(await ds.getRepository(CierreNegocio).count()).toBe(1);
    expect(await ds.getRepository(AusenciaProfesional).count()).toBe(0);
  });

  describe('Reasignación y baja (RF-107)', () => {
    const turnoDe = (id: string) =>
      ds.getRepository(Turno).findOneOrFail({
        where: { id },
        relations: { cliente: true },
      });
    const reasignar = (turnos: Turno[], profesionalId: string | null) =>
      pedir('post', 'turnos/a-resolver/reasignar', {
        turnoIds: turnos.map((turno) => turno.id),
        profesionalId,
      });
    const darDeBajaAEva = async () => {
      const [empleado] = await ds.getRepository(Empleado).find();
      return pedir('delete', `empleados/${empleado.id}`);
    };
    const chatDe = async (turno: Turno) =>
      (await turnoDe(turno.id)).cliente.telegramChatId as string;

    it('CP-S6-95: al cambiar solo el profesional, el turno pasa a la otra agenda y el cliente recibe el aviso con "Cancelar turno"', async () => {
      const turno = await guardarTurno(eva, '10:00');

      const respuesta = await pedir('patch', `turnos/${turno.id}`, {
        profesionalId: flor.id,
      }).expect(200);

      expect(respuesta.body).toMatchObject({
        horaInicio: '10:00',
        profesional: { id: flor.id },
        avisoCliente: 'ENVIADO',
      });
      const aviso = canal.ultimo(await chatDe(turno));
      expect(aviso.texto).toContain('cambió tu turno');
      expect(aviso.texto).toContain('Consulta con Florencia el');
      expect(aviso.botones).toEqual([
        [{ texto: 'Cancelar turno', dato: `rc:${turno.id}` }],
      ]);
    });

    it('CP-S6-96: con el profesional cambiado, el cliente puede cancelar a menos de 23 horas y el negocio recibe la notificación', async () => {
      const todoElDia = Object.fromEntries(
        Object.keys(HORARIO).map((dia) => [
          dia,
          [{ inicio: '00:00', fin: '23:59' }],
        ]),
      );
      await ds
        .getRepository(Negocio)
        .update(negocio.id, { horarioDisponible: todoElDia });
      // Dentro de 2 horas; si no entra en el día, mañana a la 01:00.
      const inicio = aMinutos(ahoraEnUruguay().hora) + 120;
      const turno =
        inicio + 60 < 24 * 60
          ? await guardarTurno(eva, aHora(inicio), HOY)
          : await guardarTurno(eva, '01:00', sumarDias(HOY, 1));
      const chatId = await chatDe(turno);
      const chat = { id: Number(chatId), type: 'private' };
      const from = { id: Number(chatId), is_bot: false, first_name: 'Ana' };
      const tocar = (data: string) =>
        api()
          .post('/webhooks/telegram')
          .set('X-Telegram-Bot-Api-Secret-Token', SECRETO_TELEGRAM)
          .send({
            update_id: ++secuencia + 9000,
            callback_query: {
              id: data,
              from,
              message: { message_id: 1, chat },
              data,
            },
          })
          .expect(200);

      // Sin cambios del negocio, rige el límite de 23 horas.
      await tocar(`rc:${turno.id}`);
      await tocar('cc:si');
      expect((await turnoDe(turno.id)).estado).toBe(EstadoTurno.CONFIRMADO);

      await pedir('patch', `turnos/${turno.id}`, {
        profesionalId: flor.id,
      }).expect(200);
      await tocar(`rc:${turno.id}`);
      await tocar('cc:si');

      expect((await turnoDe(turno.id)).estado).toBe(EstadoTurno.CANCELADO);
      const panel = await pedir('get', 'notificaciones').expect(200);
      expect(panel.body).toMatchObject({
        noLeidas: 1,
        notificaciones: [{ turno: { id: turno.id } }],
      });
    });

    it('CP-S6-97: un segundo cambio sin mover la hora también se avisa', async () => {
      const limpieza = await ds
        .getRepository(Servicio)
        .save({ nombre: 'Limpieza', duracionMin: 60, negocioId: negocio.id });
      const turno = await guardarTurno(eva, '10:00');
      const chat = await chatDe(turno);

      await pedir('patch', `turnos/${turno.id}`, {
        servicioId: limpieza.id,
      }).expect(200);
      await pedir('patch', `turnos/${turno.id}`, {
        profesionalId: flor.id,
      }).expect(200);

      expect(canal.de(chat).map((mensaje) => mensaje.texto)).toEqual([
        expect.stringContaining('Limpieza con Eva'),
        expect.stringContaining('Limpieza con Florencia'),
      ]);
    });

    it('CP-S6-98: no se reasigna a quien no realiza el servicio, y el turno no cambia', async () => {
      const limpieza = await ds
        .getRepository(Servicio)
        .save({ nombre: 'Limpieza', duracionMin: 60, negocioId: negocio.id });
      await pedir('patch', `profesionales/${flor.id}`, {
        todosLosServicios: false,
        servicioIds: [limpieza.id],
      }).expect(200);
      const turno = await guardarTurno(eva, '10:00');

      const respuesta = await pedir('patch', `turnos/${turno.id}`, {
        profesionalId: flor.id,
      }).expect(400);
      expect(JSON.stringify(respuesta.body)).toContain(
        'no atiende o no realiza el servicio',
      );
      const masivo = await reasignar([turno], null).expect(200);
      expect(masivo.body).toEqual({
        resueltos: [],
        sinResolver: [
          {
            id: turno.id,
            motivo: 'Ningún otro profesional realiza ese servicio',
          },
        ],
      });

      expect(await turnoDe(turno.id)).toMatchObject({
        profesionalId: eva.id,
        cambiadoPorNegocio: false,
      });
      expect(canal.enviados).toEqual([]);
    });

    it('CP-S6-99: con turnos futuros, la baja y desmarcar "Atiende turnos" se rechazan y muestran los turnos', async () => {
      const turno = await guardarTurno(eva, '10:00');

      for (const respuesta of [
        await darDeBajaAEva(),
        await pedir('patch', `profesionales/${eva.id}`, { atiende: false }),
      ]) {
        expect(respuesta.status).toBe(409);
        expect(respuesta.body).toMatchObject({
          message:
            'Eva tiene 1 turno futuro. Reasignalos o cancelalos antes de seguir.',
          motivo: 'TURNOS_FUTUROS',
          profesionalId: eva.id,
          turnos: [{ id: turno.id, fecha: FECHA, horaInicio: '10:00' }],
        });
      }

      expect(await ds.getRepository(Empleado).count()).toBe(1);
      expect(
        await ds.getRepository(Profesional).findOneBy({ id: eva.id }),
      ).toMatchObject({ atiende: true });
    });

    it('CP-S6-100 (servidor): reasignar todos los turnos permite completar la baja', async () => {
      const turnos = [
        await guardarTurno(eva, '10:00'),
        await guardarTurno(eva, '11:00'),
        await guardarTurno(eva, '10:00', sumarDias(FECHA, 1)),
      ];
      const lista = await pedir(
        'get',
        `turnos/a-resolver?profesionalId=${eva.id}`,
      ).expect(200);
      expect(lista.body).toMatchObject(
        turnos.map(({ id }) => ({ id, motivo: 'BAJA' })),
      );

      const respuesta = await reasignar(turnos, flor.id).expect(200);

      expect(respuesta.body).toEqual({
        resueltos: turnos.map(({ id }) => id),
        sinResolver: [],
      });
      expect(
        await ds.getRepository(Turno).countBy({ profesionalId: flor.id }),
      ).toBe(3);
      expect(canal.enviados).toHaveLength(3);
      expect((await darDeBajaAEva()).status).toBe(204);
    });

    it('CP-S6-101: al reasignar todos, pasan los que entran y el resto sigue en la lista con el motivo', async () => {
      const turnos = [
        await guardarTurno(eva, '10:00'),
        await guardarTurno(eva, '11:00'),
        await guardarTurno(eva, '12:00'),
      ];
      await guardarTurno(flor, '11:00');
      canal.vaciar();

      const respuesta = await reasignar(turnos, flor.id).expect(200);

      expect(respuesta.body).toEqual({
        resueltos: [turnos[0].id, turnos[2].id],
        sinResolver: [
          { id: turnos[1].id, motivo: 'Ese horario ya está ocupado.' },
        ],
      });
      const lista = await pedir(
        'get',
        `turnos/a-resolver?profesionalId=${eva.id}`,
      ).expect(200);
      expect(lista.body).toMatchObject([{ id: turnos[1].id }]);
      expect(canal.enviados).toHaveLength(2);
    });

    it('CP-S6-102: sin turnos futuros la baja se completa y el historial conserva quién atendió', async () => {
      const turno = await guardarTurno(eva, '10:00', sumarDias(HOY, -1));
      await pedir('post', `turnos/${turno.id}/cierre`, {
        resultado: 'REALIZADO',
      }).expect(200);

      expect((await darDeBajaAEva()).status).toBe(204);

      const ficha = await pedir('get', `clientes/${turno.clienteId}`).expect(
        200,
      );
      expect(ficha.body).toMatchObject({
        historial: [{ id: turno.id, profesional: 'Eva' }],
      });
    });

    it('resuelve una ausencia pasando los turnos a cualquiera, y cancela los de una baja', async () => {
      const turno = await guardarTurno(eva, '10:00');
      const deFlor = await guardarTurno(flor, '15:00');
      await ausentar(eva).expect(201);

      await reasignar([turno], null).expect(200);
      expect((await turnoDe(turno.id)).profesionalId).toBe(flor.id);
      expect(await aResolver()).toEqual([]);

      const cancelados = await pedir('post', 'turnos/a-resolver/cancelar', {
        turnoIds: [deFlor.id],
        bajaDe: flor.id,
      }).expect(200);
      expect(cancelados.body).toMatchObject({ resueltos: [deFlor.id] });
    });

    it('un empleado que atiende no reasigna sus turnos ni ve los de una baja', async () => {
      const turno = await guardarTurno(eva, '10:00');

      await pedir(
        'patch',
        `turnos/${turno.id}`,
        { profesionalId: flor.id },
        EVA,
      ).expect(403);
      await pedir(
        'post',
        'turnos/a-resolver/reasignar',
        { turnoIds: [turno.id], profesionalId: flor.id },
        EVA,
      ).expect(403);
      await pedir(
        'get',
        `turnos/a-resolver?profesionalId=${flor.id}`,
        undefined,
        EVA,
      ).expect(403);

      expect((await turnoDe(turno.id)).profesionalId).toBe(eva.id);
    });

    it('una reserva simultánea con la baja nunca deja un turno sin quien lo atienda', async () => {
      const cliente = (await guardarTurno(flor, '09:00')).clienteId;
      for (let i = 0; i < 8; i++) {
        await ds.getRepository(Profesional).update(eva.id, { atiende: true });
        await ds.getRepository(Turno).delete({ profesionalId: eva.id });

        const [alta, baja] = await Promise.all([
          pedir('post', 'turnos', {
            clienteId: cliente,
            servicioId: consulta.id,
            profesionalId: eva.id,
            fecha: FECHA,
            horaInicio: '10:00',
          }),
          pedir('patch', `profesionales/${eva.id}`, { atiende: false }),
        ]);

        // Gana una sola de las dos.
        expect([alta.status === 201, baja.status === 200].sort()).toEqual([
          false,
          true,
        ]);
      }
    });
  });

  it('lista los bloqueos vigentes y no acepta profesionales de otro negocio (RNF-7)', async () => {
    const [duena] = await ds.getRepository(Usuario).findBy({ idIAM: DUENA });
    const otro = await ds.getRepository(Negocio).save({
      nombre: 'Otro',
      plantilla: Plantilla.GENERICO,
      horarioDisponible: HORARIO,
      propietarioId: duena.id,
    });
    const ajeno = await profesionalDelDueno(ds.manager, otro.id);
    await ausentar(ajeno).expect(404);
    await ds.getRepository(CierreNegocio).save([
      { negocioId: negocio.id, desde: '2026-01-01', hasta: '2026-01-05' },
      { negocioId: otro.id, desde: FECHA, hasta: FECHA },
    ]);

    await pedir('post', 'bloqueos/cierres', {
      desde: FECHA,
      hasta: FECHA,
      descripcion: ' Vacaciones ',
    }).expect(201);
    await ausentar(eva, { horaInicio: '14:00', horaFin: '16:00' }).expect(201);

    const respuesta = await pedir('get', 'bloqueos').expect(200);
    expect(respuesta.body).toMatchObject({
      cierres: [{ desde: FECHA, hasta: FECHA, descripcion: 'Vacaciones' }],
      ausencias: [
        {
          profesional: { id: eva.id, nombre: 'Eva' },
          horaInicio: '14:00',
          horaFin: '16:00',
        },
      ],
    });
  });
});
