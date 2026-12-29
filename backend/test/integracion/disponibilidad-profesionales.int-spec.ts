import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import {
  DestinatarioPolitica,
  PoliticaPrivacidad,
} from '../../src/consentimiento/entities/politica-privacidad.entity';
import {
  ahoraEnUruguay,
  aHora,
  aMinutos,
  diaDeLaSemana,
} from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import {
  Canal,
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  Plantilla,
  TipoHorario,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { marcarComoProfesional } from '../../src/nucleo/profesionales/alta-profesional';
import { inicioDelTurno } from '../../src/nucleo/mensajeria/avisos/avisos-cliente.service';
import { RecordatoriosService } from '../../src/nucleo/mensajeria/recordatorios/recordatorios.service';
import { OPCIONES_LIMITE } from '../../src/nucleo/reservas/limite-peticiones';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { CanalFalso, SECRETO_TELEGRAM } from '../utils/canal-falso';
import { profesionalDelDueno } from '../utils/dueno-atiende';
import { firmar, MercadoPagoFalso } from '../utils/mercado-pago-falso';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const FECHA = sumarDias(HOY, 7);
const DIA = diaDeLaSemana(FECHA);
const DIAS = [
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
];
const HORARIO = Object.fromEntries(
  DIAS.map((dia) => [dia, [{ inicio: '09:00', fin: '12:00' }]]),
);
const IAM_DUENA = 'aaaaaaaa-0000-4000-8000-000000000201';
const IAM_EVA = 'cccccccc-0000-4000-8000-000000000203';
const CHAT = '7001';

describe('Disponibilidad por profesional (RF-102, RF-103)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let mp: MercadoPagoFalso;
  let canal: CanalFalso;
  let negocio: Negocio;
  let consulta: Servicio;
  let cliente: Cliente;
  let politica: PoliticaPrivacidad;
  let flor: Profesional;
  let eva: Profesional;
  let usuarioEva: Usuario;
  let secuencia = 0;

  const api = () => request(app.getHttpServer());
  const como = (sub: string) => `Bearer ${firmarToken({ sub })}`;
  const base = () => `/negocios/${negocio.id}`;
  const publica = () => `/publico/negocios/${negocio.id}`;

  function patch(ruta: string, datos: object, sub = IAM_DUENA) {
    return api()
      .patch(`${base()}/${ruta}`)
      .set('Authorization', como(sub))
      .send(datos);
  }

  async function horarios(fecha = FECHA, servicio = consulta) {
    const respuesta = await api()
      .get(`${publica()}/disponibilidad`)
      .query({ servicioId: servicio.id, fecha })
      .expect(200);
    return respuesta.body as { atiende: boolean; horarios: string[] };
  }

  /** Reserva web sin elegir profesional ("Cualquiera"); un teléfono distinto cada vez. */
  function reservar(
    horaInicio: string,
    metodoPago = MetodoPago.EFECTIVO,
    extra: object = {},
  ) {
    return api()
      .post(`${publica()}/reservas`)
      .send({
        servicioId: consulta.id,
        fecha: FECHA,
        horaInicio,
        nombre: 'Ana',
        telefono: `0991${String(++secuencia).padStart(5, '0')}`,
        politicaId: politica.id,
        metodoPago,
        ...extra,
      });
  }

  function guardarTurno(
    profesional: Profesional,
    hora: string,
    extra: Partial<Turno> = {},
  ): Promise<Turno> {
    return ds.getRepository(Turno).save({
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
      profesionalId: profesional.id,
      fecha: FECHA,
      horaInicio: hora,
      horaFin: aHora(aMinutos(hora) + 30),
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      ...extra,
    } as Turno);
  }

  const chat = { id: Number(CHAT), type: 'private' };
  const from = { id: Number(CHAT), is_bot: false, first_name: 'Ana' };
  const alBot = (cuerpo: object) =>
    api()
      .post('/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', SECRETO_TELEGRAM)
      .send({ update_id: ++secuencia + 5000, ...cuerpo })
      .expect(200);
  const escribir = (text: string) =>
    alBot({ message: { message_id: 1, chat, from, text } });
  const tocar = (data: string) =>
    alBot({
      callback_query: {
        id: `toque-${secuencia}`,
        from,
        message: { message_id: 1, chat },
        data,
      },
    });
  const compartirContacto = (telefono: string) =>
    alBot({
      message: {
        message_id: 1,
        chat,
        from,
        contact: {
          phone_number: telefono,
          first_name: 'Ana',
          user_id: Number(CHAT),
        },
      },
    });
  /** Datos de los botones del último mensaje del bot. */
  const opciones = () =>
    (canal.ultimo(CHAT).botones ?? []).flat().map((boton) => boton.dato);

  async function quienAtiende(respuesta: request.Response): Promise<string> {
    const { reservaId } = respuesta.body as { reservaId: string };
    const turno = await ds.getRepository(Turno).findOneOrFail({
      where: { id: reservaId },
      relations: { profesional: true },
    });
    return turno.profesional.nombreVisible;
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    politica = await ds.getRepository(PoliticaPrivacidad).findOneByOrFail({
      destinatario: DestinatarioPolitica.CLIENTE,
      version: '1.1',
    });
    mp = new MercadoPagoFalso();
    canal = new CanalFalso();
    app = await crearAppDePrueba(
      ds,
      { ...OPCIONES_LIMITE, skipIf: () => true },
      mp,
      canal,
    );
  });

  /** Un negocio con dos profesionales: Florencia (dueña) y Eva (empleada). */
  beforeEach(async () => {
    await ds.query('TRUNCATE "usuario", "conversacion_bot" CASCADE');
    canal.vaciar();
    const [duena, empleada] = await ds.getRepository(Usuario).save([
      { idIAM: IAM_DUENA, nombre: 'Florencia', correo: 'f@x.com' },
      { idIAM: IAM_EVA, nombre: 'Eva', correo: 'eva@x.com' },
    ]);
    usuarioEva = empleada;
    negocio = await ds.getRepository(Negocio).save({
      nombre: 'Consultorio',
      plantilla: Plantilla.ODONTOLOGIA,
      horarioDisponible: HORARIO,
      propietarioId: duena.id,
    });
    await ds.getRepository(Empleado).save({
      negocioId: negocio.id,
      usuarioId: usuarioEva.id,
      paneles: ['agenda', 'servicios'],
    });
    await marcarComoProfesional(ds.manager, negocio.id, usuarioEva);
    flor = await profesionalDelDueno(ds.manager, negocio.id);
    eva = await ds.getRepository(Profesional).findOneByOrFail({
      negocioId: negocio.id,
      usuarioId: usuarioEva.id,
    });
    consulta = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 30,
      precio: '1500.00',
      negocioId: negocio.id,
    });
    cliente = await ds.getRepository(Cliente).save({
      nombre: 'Bruno',
      telefono: '+59899123456',
      negocioId: negocio.id,
    });
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  it('CP-S6-62: con un profesional ocupado y otro libre, el horario se ofrece', async () => {
    await guardarTurno(flor, '10:00');

    expect((await horarios()).horarios).toContain('10:00');
  });

  it('CP-S6-63: con todos los profesionales ocupados, el horario no se ofrece', async () => {
    await guardarTurno(flor, '10:00');
    await guardarTurno(eva, '10:00');

    const { horarios: libres } = await horarios();
    expect(libres).not.toContain('10:00');
    expect(libres).toEqual(['09:00', '09:30', '10:30', '11:00', '11:30']);
  });

  it('CP-S6-65: con un solo profesional libre, de dos reservas simultáneas se confirma una', async () => {
    await guardarTurno(flor, '10:00');

    const respuestas = await Promise.all([
      reservar('10:00'),
      reservar('10:00'),
    ]);

    const [buena, conflicto] = respuestas.sort((a, b) => a.status - b.status);
    expect(buena.status).toBe(201);
    expect(await quienAtiende(buena)).toBe('Eva');
    expect(conflicto.status).toBe(409);
    expect(conflicto.body).toMatchObject({
      motivo: 'HORARIO_NO_DISPONIBLE',
      horarios: ['09:00', '09:30', '10:30', '11:00', '11:30'],
    });
  });

  it('con dos profesionales libres, dos reservas simultáneas se confirman, una con cada uno', async () => {
    const respuestas = await Promise.all([
      reservar('10:00'),
      reservar('10:00'),
    ]);

    expect(respuestas.map((r) => r.status)).toEqual([201, 201]);
    const quienes = await Promise.all(respuestas.map(quienAtiende));
    expect(quienes.sort()).toEqual(['Eva', 'Florencia']);
  });

  it('CP-S6-76: "Cualquiera" asigna al que tiene menos turnos ese día', async () => {
    await guardarTurno(flor, '09:00');
    await guardarTurno(flor, '09:30');
    await guardarTurno(eva, '09:00');

    expect(await quienAtiende(await reservar('11:00').expect(201))).toBe('Eva');
  });

  it('CP-S6-77: si empatan en turnos, "Cualquiera" asigna al que se incorporó primero', async () => {
    await guardarTurno(flor, '09:00');
    await guardarTurno(eva, '09:30');
    // Los cancelados no cuentan.
    await guardarTurno(flor, '10:00', { estado: EstadoTurno.CANCELADO });

    expect(await quienAtiende(await reservar('11:00').expect(201))).toBe(
      'Florencia',
    );
  });

  it('CP-S6-70: franjas superpuestas y fechas pasadas se rechazan y no se guardan', async () => {
    const superpuestas = await patch(`servicios/${consulta.id}`, {
      tipoHorario: TipoHorario.SEMANAL,
      horario: {
        lunes: [
          { inicio: '09:00', fin: '12:00' },
          { inicio: '11:00', fin: '13:00' },
        ],
      },
    }).expect(400);
    expect(superpuestas.body).toMatchObject({
      campos: [
        { campo: 'horario', mensaje: 'Las franjas del lunes se superponen' },
      ],
    });
    const ayer = sumarDias(HOY, -1);
    const pasada = await patch(`servicios/${consulta.id}`, {
      nombre: 'Otro nombre',
      tipoHorario: TipoHorario.FECHAS,
      horario: { [ayer]: [{ inicio: '09:00', fin: '12:00' }] },
    }).expect(400);
    expect(JSON.stringify(pasada.body)).toContain('ya pasó');

    expect(
      await ds.getRepository(Servicio).findOneBy({ id: consulta.id }),
    ).toMatchObject({
      nombre: 'Consulta',
      tipoHorario: TipoHorario.NEGOCIO,
      horario: null,
    });
  });

  it('un servicio por fechas se ofrece solo ese día, en la web y en el bot', async () => {
    await patch(`servicios/${consulta.id}`, {
      tipoHorario: TipoHorario.FECHAS,
      horario: { [FECHA]: [{ inicio: '15:00', fin: '16:00' }] },
    }).expect(200);

    expect(await horarios()).toEqual({
      fecha: FECHA,
      atiende: true,
      horarios: ['15:00', '15:30'],
    });
    expect((await horarios(sumarDias(FECHA, 1))).atiende).toBe(false);

    await escribir(`/start ${negocio.id}`);
    for (const dato of ['menu:reservar', `srv:${consulta.id}`, 'prof:todos']) {
      await tocar(dato);
    }
    const fechas = (canal.ultimo(CHAT).botones ?? []).flat();
    expect(fechas.map((boton) => boton.dato)).toEqual([`f:${FECHA}`]);
  });

  it('CP-S6-71: quitar un día del horario del profesional conserva su turno y deja de ofrecerlo', async () => {
    await patch(`profesionales/${flor.id}`, { atiende: false }).expect(200);
    const turno = await guardarTurno(eva, '10:00');
    const sinEseDia = { ...HORARIO };
    delete sinEseDia[DIA];

    await patch(`profesionales/${eva.id}`, { horario: sinEseDia }).expect(200);

    expect(await horarios()).toMatchObject({ atiende: false, horarios: [] });
    expect(
      await ds.getRepository(Turno).findOneBy({ id: turno.id }),
    ).toMatchObject({
      estado: EstadoTurno.CONFIRMADO,
      profesionalId: eva.id,
      horaInicio: '10:00:00',
    });

    // Con nulo vuelve a seguir el horario del negocio.
    await patch(`profesionales/${eva.id}`, { horario: null }).expect(200);
    expect((await horarios()).atiende).toBe(true);
  });

  it('CP-S6-72: un servicio que no realiza ningún profesional no se ofrece', async () => {
    const limpieza = await ds
      .getRepository(Servicio)
      .save({ nombre: 'Limpieza', duracionMin: 30, negocioId: negocio.id });
    for (const { id } of [flor, eva]) {
      await patch(`profesionales/${id}`, {
        todosLosServicios: false,
        servicioIds: [consulta.id],
      }).expect(200);
    }

    const respuesta = await api().get(publica()).expect(200);
    const { servicios } = respuesta.body as { servicios: { nombre: string }[] };
    expect(servicios.map((s) => s.nombre)).toEqual(['Consulta']);
    expect(await horarios(FECHA, limpieza)).toMatchObject({
      atiende: false,
      horarios: [],
    });
    // El negocio ve cuáles no se ofrecen.
    const propios = await api()
      .get(`${base()}/servicios`)
      .set('Authorization', como(IAM_DUENA))
      .expect(200);
    expect(propios.body).toMatchObject([
      { nombre: 'Consulta', seOfrece: true },
      { nombre: 'Limpieza', seOfrece: false },
    ]);
    const alta = await api()
      .post(`${base()}/turnos`)
      .set('Authorization', como(IAM_DUENA))
      .send({
        clienteId: cliente.id,
        servicioId: limpieza.id,
        fecha: FECHA,
        horaInicio: '10:00',
      })
      .expect(409);
    expect(alta.body).toMatchObject({
      motivo: 'SIN_PROFESIONAL',
      sugerencias: [],
    });
  });

  it('CP-S6-73: al alargar un servicio, los choques se controlan en la agenda de cada profesional', async () => {
    const pendiente = {
      estado: EstadoTurno.PENDIENTE_PAGO,
      retenidoHasta: new Date(Date.now() + 10 * 60_000),
    };
    const deFlor = await guardarTurno(flor, '09:00', pendiente);
    const deEva = await guardarTurno(eva, '09:30', pendiente);

    // Se superponen entre sí, pero cada uno está en su agenda.
    await patch(`servicios/${consulta.id}`, { duracionMin: 60 }).expect(200);

    const turnos = ds.getRepository(Turno);
    expect((await turnos.findOneByOrFail({ id: deFlor.id })).horaFin).toBe(
      '10:00:00',
    );
    expect((await turnos.findOneByOrFail({ id: deEva.id })).horaFin).toBe(
      '10:30:00',
    );

    // En la misma agenda sí chocan: se rechaza el cambio completo.
    await guardarTurno(eva, '10:30');
    await patch(`servicios/${consulta.id}`, { duracionMin: 90 }).expect(409);
    expect((await turnos.findOneByOrFail({ id: deFlor.id })).horaFin).toBe(
      '10:00:00',
    );
  });

  it('CP-S6-74: con 5 profesionales y 100 turnos en la fecha, responde en menos de 2 segundos', async () => {
    const usuarios = await ds.getRepository(Usuario).save(
      ['Uno', 'Dos', 'Tres'].map((nombre, i) => ({
        idIAM: `iam-extra-${i}`,
        nombre,
        correo: `${nombre}@x.com`,
      })),
    );
    for (const usuario of usuarios) {
      await marcarComoProfesional(ds.manager, negocio.id, usuario);
    }
    await ds.getRepository(Negocio).update(negocio.id, {
      horarioDisponible: { [DIA]: [{ inicio: '08:00', fin: '20:00' }] },
    });
    const profesionales = await ds
      .getRepository(Profesional)
      .findBy({ negocioId: negocio.id });
    expect(profesionales).toHaveLength(5);
    for (const profesional of profesionales) {
      for (let i = 0; i < 20; i++) {
        await guardarTurno(profesional, aHora(8 * 60 + i * 30));
      }
    }

    const inicio = performance.now();
    const { horarios: libres } = await horarios();

    expect(performance.now() - inicio).toBeLessThan(2000);
    expect(libres).toEqual(['18:00', '18:30', '19:00', '19:30']);
  });

  describe('Pago aprobado tarde (CU 8)', () => {
    /** Reserva en línea a las 10:00 con la retención ya vencida. */
    async function reservaVencida(profesional: Profesional) {
      const respuesta = await reservar('10:00', MetodoPago.MERCADO_PAGO).expect(
        201,
      );
      const { reservaId } = respuesta.body as { reservaId: string };
      await ds.getRepository(Turno).update(reservaId, {
        retenidoHasta: new Date(Date.now() - 60_000),
        profesionalId: profesional.id,
      });
      return ds.getRepository(Pago).findOneByOrFail({ turnoId: reservaId });
    }

    async function aprobar(pago: Pago): Promise<EstadoTurno> {
      const id = String(9000 + ++secuencia);
      mp.pagos.set(id, {
        id,
        estado: 'approved',
        monto: 1500,
        referencia: pago.id,
      });
      await api()
        .post('/webhooks/mercadopago')
        .query({ 'data.id': id, type: 'payment' })
        .set('x-request-id', `pedido-${id}`)
        .set('x-signature', firmar(id, `pedido-${id}`))
        .send({ type: 'payment', data: { id } })
        .expect(200);
      expect(
        (await ds.getRepository(Pago).findOneByOrFail({ id: pago.id })).estado,
      ).toBe(EstadoPago.APROBADO);
      const turno = await ds
        .getRepository(Turno)
        .findOneByOrFail({ id: pago.turnoId });
      return turno.estado;
    }

    it('CP-S6-81: se confirma si a esa hora solo está ocupado otro profesional', async () => {
      const pago = await reservaVencida(eva);
      await guardarTurno(flor, '10:00');

      expect(await aprobar(pago)).toBe(EstadoTurno.CONFIRMADO);
    });

    it('queda a devolver si su profesional ya tomó otro turno o dejó de atender', async () => {
      const ocupado = await reservaVencida(eva);
      await guardarTurno(eva, '10:00');
      expect(await aprobar(ocupado)).toBe(EstadoTurno.CANCELADO);

      const sinProfesional = await reservaVencida(flor);
      await patch(`profesionales/${flor.id}`, { atiende: false }).expect(200);
      expect(await aprobar(sinProfesional)).toBe(EstadoTurno.CANCELADO);
    });
  });

  describe('Elección del profesional (RF-104)', () => {
    async function horariosDe(profesional: Profesional): Promise<string[]> {
      const respuesta = await api()
        .get(`${publica()}/disponibilidad`)
        .query({
          servicioId: consulta.id,
          fecha: FECHA,
          profesionalId: profesional.id,
        })
        .expect(200);
      return (respuesta.body as { horarios: string[] }).horarios;
    }
    /** Llega por el bot hasta elegir el profesional. */
    async function elegirEnElBot(profesional: Profesional) {
      await escribir(`/start ${negocio.id}`);
      await tocar('menu:reservar');
      await tocar(`srv:${consulta.id}`);
      await tocar(`prof:${profesional.id}`);
    }

    it('CP-S6-55: al desmarcar "Atiende turnos" deja de ofrecerse en la web y en el bot, y conserva su acceso', async () => {
      const bruno = await ds
        .getRepository(Usuario)
        .save({ idIAM: 'iam-bruno', nombre: 'Bruno', correo: 'b@x.com' });
      await marcarComoProfesional(ds.manager, negocio.id, bruno);
      const enLaWeb = async () => {
        const body = (await api().get(publica()).expect(200)).body as unknown;
        return (
          body as { servicios: { profesionales: { nombre: string }[] }[] }
        ).servicios[0].profesionales.map(({ nombre }) => nombre);
      };
      const enElBot = async () => {
        await escribir(`/start ${negocio.id}`);
        await tocar('menu:reservar');
        await tocar(`srv:${consulta.id}`);
        return opciones();
      };
      expect(await enLaWeb()).toContain('Eva');
      expect(await enElBot()).toContain(`prof:${eva.id}`);

      await patch(`profesionales/${eva.id}`, { atiende: false }).expect(200);

      expect(await enLaWeb()).toEqual(['Florencia', 'Bruno']);
      const ofrecidos = await enElBot();
      expect(ofrecidos).toContain(`prof:${flor.id}`);
      expect(ofrecidos).not.toContain(`prof:${eva.id}`);
      await api()
        .get(`${base()}/turnos?fecha=${FECHA}`)
        .set('Authorization', como(IAM_EVA))
        .expect(200);
    });

    it('CP-S6-59: los datos públicos muestran el nombre visible, sin el correo ni el nombre de la cuenta', async () => {
      await patch(`profesionales/${eva.id}`, {
        nombreVisible: 'Dra. López',
      }).expect(200);

      const respuesta = await api().get(publica()).expect(200);

      expect(respuesta.body).toMatchObject({
        servicios: [
          {
            nombre: 'Consulta',
            profesionales: [
              { id: flor.id, nombre: 'Florencia' },
              { id: eva.id, nombre: 'Dra. López' },
            ],
          },
        ],
      });
      const texto = JSON.stringify(respuesta.body);
      expect(texto).not.toContain('eva@x.com');
      expect(texto).not.toContain('"Eva"');
    });

    it('CP-S6-75 (servidor): con un profesional elegido, ve solo sus horarios y el turno queda en su agenda', async () => {
      await guardarTurno(eva, '10:00');

      expect(await horariosDe(eva)).not.toContain('10:00');
      expect(await horariosDe(flor)).toContain('10:00');
      const ocupado = await reservar('10:00', undefined, {
        profesionalId: eva.id,
      }).expect(409);
      expect((ocupado.body as { horarios: string[] }).horarios).not.toContain(
        '10:00',
      );

      // Eva tiene más turnos que Florencia: igual se respeta la elección.
      const reserva = await reservar('11:00', undefined, {
        profesionalId: eva.id,
      }).expect(201);
      expect(reserva.body).toMatchObject({ profesional: 'Eva' });
      expect(await quienAtiende(reserva)).toBe('Eva');
    });

    it('si el profesional elegido ya no atiende, la web lo informa y no reserva', async () => {
      await patch(`profesionales/${eva.id}`, { atiende: false }).expect(200);

      const respuesta = await reservar('10:00', undefined, {
        profesionalId: eva.id,
      }).expect(409);

      expect(respuesta.body).toMatchObject({
        motivo: 'PROFESIONAL_NO_DISPONIBLE',
      });
      await reservar('10:00', undefined, { profesionalId: 'x' }).expect(400);
      expect(await ds.getRepository(Turno).count()).toBe(0);
    });

    it('CP-S6-78 (servidor): si un solo profesional realiza el servicio, el bot no pregunta y la web recibe uno solo', async () => {
      await patch(`profesionales/${eva.id}`, { atiende: false }).expect(200);

      await escribir(`/start ${negocio.id}`);
      await tocar('menu:reservar');
      await tocar(`srv:${consulta.id}`);

      expect(canal.ultimo(CHAT).texto).toBe('¿Qué día te queda bien?');
      const respuesta = await api().get(publica()).expect(200);
      expect(respuesta.body).toMatchObject({
        servicios: [{ profesionales: [{ nombre: 'Florencia' }] }],
      });
      // Con una sola persona no se la nombra en la confirmación.
      const reserva = await reservar('10:00').expect(201);
      expect(reserva.body).toMatchObject({ profesional: null });
    });

    it('CP-S6-79 (servidor): el bot ofrece los profesionales, muestra los horarios del elegido y la confirmación lo nombra', async () => {
      await guardarTurno(eva, '10:00');

      await escribir(`/start ${negocio.id}`);
      await tocar('menu:reservar');
      await tocar(`srv:${consulta.id}`);
      expect(canal.ultimo(CHAT)).toMatchObject({
        texto: '¿Con quién querés atenderte?',
        botones: [
          [{ texto: 'Cualquiera', dato: 'prof:todos' }],
          [{ texto: 'Florencia', dato: `prof:${flor.id}` }],
          [{ texto: 'Eva', dato: `prof:${eva.id}` }],
        ],
      });
      await tocar(`prof:${eva.id}`);
      await tocar(`f:${FECHA}`);
      expect(opciones()).toContain('h:09:30');
      expect(opciones()).not.toContain('h:10:00');
      await tocar('h:09:30');
      await tocar('cons:si');
      await escribir('Ana Pérez');
      await compartirContacto('+59899777888');
      await tocar('pago:EF');
      expect(canal.ultimo(CHAT).texto).toContain('• Profesional: Eva');
      await tocar('conf:si');

      expect(canal.ultimo(CHAT).texto).toContain('Consulta con Eva el');
      expect(
        await ds
          .getRepository(Turno)
          .findOneBy({ horaInicio: '09:30', profesionalId: eva.id }),
      ).toMatchObject({ canal: Canal.TELEGRAM });
    });

    it('CP-S6-80: si el profesional elegido deja de atender, el bot avisa y vuelve a mostrar las opciones', async () => {
      const bruno = await ds
        .getRepository(Usuario)
        .save({ idIAM: 'iam-bruno', nombre: 'Bruno', correo: 'b@x.com' });
      await marcarComoProfesional(ds.manager, negocio.id, bruno);
      await elegirEnElBot(eva);
      await patch(`profesionales/${eva.id}`, { atiende: false }).expect(200);
      canal.vaciar();

      await tocar(`f:${FECHA}`);

      expect(canal.de(CHAT).map((mensaje) => mensaje.texto)).toEqual([
        'El profesional que elegiste ya no está disponible.',
        '¿Con quién querés atenderte?',
      ]);
      expect(opciones()).toHaveLength(3);
      expect(opciones()).not.toContain(`prof:${eva.id}`);
    });

    it('si deja de atender justo antes de confirmar, el bot no reserva y ofrece seguir con quien queda', async () => {
      await elegirEnElBot(eva);
      for (const dato of [`f:${FECHA}`, 'h:09:30', 'cons:si']) {
        await tocar(dato);
      }
      await escribir('Ana Pérez');
      await compartirContacto('+59899777888');
      await tocar('pago:EF');
      await patch(`profesionales/${eva.id}`, { atiende: false }).expect(200);
      canal.vaciar();

      await tocar('conf:si');

      expect(canal.de(CHAT).map((mensaje) => mensaje.texto)).toEqual([
        'El profesional que elegiste ya no está disponible.',
        '¿Qué día te queda bien?',
      ]);
      expect(await ds.getRepository(Turno).count()).toBe(0);
    });

    it('los avisos y los recordatorios nombran al profesional solo si atiende más de una persona', async () => {
      await ds
        .getRepository(Cliente)
        .update(cliente.id, { telegramChatId: CHAT });
      const crear = (horaInicio: string) =>
        api()
          .post(`${base()}/turnos`)
          .set('Authorization', como(IAM_DUENA))
          .send({
            clienteId: cliente.id,
            servicioId: consulta.id,
            profesionalId: flor.id,
            fecha: FECHA,
            horaInicio,
          })
          .expect(201);
      const recordar = () =>
        app
          .get(RecordatoriosService)
          .ejecutar(
            new Date(inicioDelTurno(FECHA, '10:00').getTime() - 120 * 60_000),
          );

      await crear('10:00');
      expect(canal.ultimo(CHAT).texto).toContain('Consulta con Florencia el');
      await recordar();
      expect(canal.ultimo(CHAT).texto).toContain(
        'turno de Consulta con Florencia en',
      );

      await patch(`profesionales/${eva.id}`, { atiende: false }).expect(200);
      await crear('11:00');
      expect(canal.ultimo(CHAT).texto).toContain('Consulta el');
    });
  });

  describe('Agenda del negocio', () => {
    it('al editar, el turno sigue con su profesional y se valida en su agenda', async () => {
      const turno = await guardarTurno(eva, '09:00');
      await guardarTurno(eva, '10:00');

      // Florencia está libre a las 10:00, pero el turno es de Eva.
      const conflicto = await patch(`turnos/${turno.id}`, {
        horaInicio: '10:00',
      }).expect(409);
      expect(conflicto.body).toMatchObject({ motivo: 'OCUPADO' });

      const movido = await patch(`turnos/${turno.id}`, {
        horaInicio: '11:00',
      }).expect(200);
      expect(movido.body).toMatchObject({
        horaInicio: '11:00',
        profesional: { id: eva.id, nombre: 'Eva' },
      });
    });

    it('no cambia a un servicio que su profesional no realiza', async () => {
      const limpieza = await ds
        .getRepository(Servicio)
        .save({ nombre: 'Limpieza', duracionMin: 30, negocioId: negocio.id });
      await patch(`profesionales/${eva.id}`, {
        todosLosServicios: false,
        servicioIds: [consulta.id],
      }).expect(200);
      const turno = await guardarTurno(eva, '09:00');

      const respuesta = await patch(`turnos/${turno.id}`, {
        servicioId: limpieza.id,
      }).expect(409);

      expect(respuesta.body).toMatchObject({
        message: 'Eva no realiza ese servicio',
      });
    });
  });

  it('CP-S6-60 (horarios): un empleado que edita servicios no puede cambiar su horario', async () => {
    await patch(
      `servicios/${consulta.id}`,
      { nombre: 'Control' },
      IAM_EVA,
    ).expect(200);
    await patch(
      `servicios/${consulta.id}`,
      {
        tipoHorario: TipoHorario.SEMANAL,
        horario: { lunes: [{ inicio: '09:00', fin: '10:00' }] },
      },
      IAM_EVA,
    ).expect(403);
    await patch(
      `profesionales/${eva.id}`,
      { horario: { lunes: [{ inicio: '09:00', fin: '10:00' }] } },
      IAM_EVA,
    ).expect(403);

    expect(
      await ds.getRepository(Servicio).findOneBy({ id: consulta.id }),
    ).toMatchObject({ nombre: 'Control', tipoHorario: TipoHorario.NEGOCIO });
  });
});
