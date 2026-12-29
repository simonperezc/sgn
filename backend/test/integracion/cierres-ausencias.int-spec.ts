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
