import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ConsentimientoService } from '../../src/consentimiento/consentimiento.service';
import { ConsentimientoInformado } from '../../src/consentimiento/entities/consentimiento-informado.entity';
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
  Plantilla,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Pago } from '../../src/nucleo/entities/pago.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import {
  LIMITE_RESERVAS,
  OPCIONES_LIMITE,
} from '../../src/nucleo/reservas/limite-peticiones';
import {
  MAX_RESERVAS_WEB_POR_TELEFONO,
  sumarDias,
} from '../../src/nucleo/reservas/reserva-publica.service';
import { MercadoPagoFalso } from '../utils/mercado-pago-falso';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

// Las reservas públicas solo aceptan fechas de los próximos 60 días.
const HOY = ahoraEnUruguay().fecha;
const FECHA = sumarDias(HOY, 7);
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
const IAM = 'aaaaaaaa-0000-4000-8000-0000000000f1';

interface ReservaRespuesta {
  reservaId: string;
  estado: string;
  metodoPago: string;
  estadoPago: string;
  horaInicio: string;
  horaFin: string;
  servicio: string;
}

interface ErrorRespuesta {
  message: string;
  motivo?: string;
  horarios?: string[];
  campos?: { campo: string; mensaje: string }[];
}

describe('Reserva vía formulario web con consentimiento y pago en efectivo (CU 7, CU 8 2s)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocio: Negocio;
  let consulta: Servicio;
  let politicaCliente: PoliticaPrivacidad;
  let politicaUsuario: PoliticaPrivacidad;

  const api = () => request(app.getHttpServer());
  const ruta = `/publico/negocios/`;
  const reservas = () => `${ruta}${negocio.id}/reservas`;

  function reservar(datos: Record<string, unknown> = {}) {
    return api()
      .post(reservas())
      .send({
        servicioId: consulta.id,
        fecha: FECHA,
        horaInicio: '09:00',
        nombre: 'Ana Pérez',
        telefono: '099 123 456',
        nota: 'Primera consulta',
        politicaId: politicaCliente.id,
        metodoPago: MetodoPago.EFECTIVO,
        ...datos,
      });
  }

  async function contar() {
    return {
      clientes: await ds.getRepository(Cliente).count(),
      turnos: await ds.getRepository(Turno).count(),
      consentimientos: await ds.getRepository(ConsentimientoInformado).count(),
      pagos: await ds.getRepository(Pago).count(),
    };
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const duena = await ds
      .getRepository(Usuario)
      .save({ idIAM: IAM, nombre: 'Dueña', correo: 'd@ejemplo.com' });
    negocio = await ds.getRepository(Negocio).save({
      nombre: 'Consultorio Pérez',
      horarioDisponible: HORARIO,
      plantilla: Plantilla.ODONTOLOGIA,
      propietarioId: duena.id,
    });
    consulta = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 30,
      precio: '1500.00',
      negocioId: negocio.id,
    });
    politicaCliente = await ds
      .getRepository(PoliticaPrivacidad)
      .findOneByOrFail({
        destinatario: DestinatarioPolitica.CLIENTE,
        version: '1.1',
      });
    politicaUsuario = await ds
      .getRepository(PoliticaPrivacidad)
      .findOneByOrFail({
        destinatario: DestinatarioPolitica.USUARIO,
        version: '1.1',
      });
    // Sin límite de pedidos: esta suite hace muchas reservas seguidas.
    // Mercado Pago sin configurar: esta suite prueba la reserva en efectivo.
    const sinMercadoPago = new MercadoPagoFalso();
    sinMercadoPago.activo = false;
    app = await crearAppDePrueba(
      ds,
      { ...OPCIONES_LIMITE, skipIf: () => true },
      sinMercadoPago,
    );
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "pago", "turno", "consentimiento_informado", "cliente" CASCADE',
    );
  });

  it('muestra la cláusula de clientes con el nombre del negocio e informa que los datos se alojan en EE. UU. (soporte de CP-S4-20)', async () => {
    const respuesta = await api()
      .get(`${ruta}${negocio.id}/politica`)
      .expect(200);
    const politica = respuesta.body as {
      id: string;
      version: string;
      texto: string;
    };

    expect(politica.id).toBe(politicaCliente.id);
    expect(politica.version).toBe('1.1');
    expect(politica.texto).toContain('Consultorio Pérez es responsable');
    expect(politica.texto).toContain('Estados Unidos');
    expect(politica.texto).toContain('antecedentes de salud');
    expect(politica.texto).not.toContain('{negocio}');
  });

  it('la cláusula de clientes no reemplaza a la de usuarios ni sirve para crear una cuenta', async () => {
    const consentimiento = app.get(ConsentimientoService);
    expect((await consentimiento.obtenerPoliticaVigente()).id).toBe(
      politicaUsuario.id,
    );
    await expect(
      consentimiento.registrarAceptacion(politicaCliente.id),
    ).rejects.toThrow('La versión de la política no existe');
  });

  it('reserva en efectivo: crea el cliente, el consentimiento, el turno confirmado y el pago pendiente (soporte de CP-S4-11, 21, 23 y 38)', async () => {
    const respuesta = await reservar().expect(201);
    const reserva = respuesta.body as ReservaRespuesta;

    expect(reserva).toMatchObject({
      estado: EstadoTurno.CONFIRMADO,
      metodoPago: MetodoPago.EFECTIVO,
      estadoPago: EstadoPago.PENDIENTE,
      horaInicio: '09:00',
      horaFin: '09:30',
      servicio: 'Consulta',
    });

    const cliente = await ds
      .getRepository(Cliente)
      .findOneByOrFail({ negocioId: negocio.id });
    expect(cliente).toMatchObject({
      nombre: 'Ana Pérez',
      telefono: '+59899123456',
    });

    const turno = await ds
      .getRepository(Turno)
      .findOneByOrFail({ id: reserva.reservaId });
    expect(turno).toMatchObject({
      clienteId: cliente.id,
      canal: Canal.WEB,
      estado: EstadoTurno.CONFIRMADO,
      notaCliente: 'Primera consulta',
      nombreInformado: 'Ana Pérez',
      retenidoHasta: null,
    });

    const consentimiento = await ds
      .getRepository(ConsentimientoInformado)
      .findOneOrFail({
        where: { clienteId: cliente.id },
        relations: { politica: true },
      });
    expect(consentimiento.politica.version).toBe('1.1');
    expect(consentimiento.politica.destinatario).toBe(
      DestinatarioPolitica.CLIENTE,
    );
    expect(consentimiento.usuarioId).toBeNull();
    expect(consentimiento.fechaHora).toBeInstanceOf(Date);

    const pago = await ds
      .getRepository(Pago)
      .findOneByOrFail({ turnoId: turno.id });
    expect(pago).toMatchObject({
      monto: '1500.00',
      metodo: MetodoPago.EFECTIVO,
      estado: EstadoPago.PENDIENTE,
      idTransaccionMp: null,
    });

    // El negocio ve la reserva en su agenda, con la nota.
    const agenda = await api()
      .get(`/negocios/${negocio.id}/turnos`)
      .query({ fecha: FECHA })
      .set('Authorization', `Bearer ${firmarToken({ sub: IAM })}`)
      .expect(200);
    expect(agenda.body).toEqual([
      expect.objectContaining({
        id: turno.id,
        canal: Canal.WEB,
        notaCliente: 'Primera consulta',
        nombreInformado: 'Ana Pérez',
      }),
    ]);
  });

  it('la nota es opcional (soporte de CP-S4-12)', async () => {
    const respuesta = await reservar({ nota: undefined }).expect(201);
    const turno = await ds
      .getRepository(Turno)
      .findOneByOrFail({ id: (respuesta.body as ReservaRespuesta).reservaId });
    expect(turno.notaCliente).toBeNull();
  });

  it('CP-S4-13: una nota con código HTML y de script se guarda y se devuelve como texto plano', async () => {
    const nota = '<script>alert("x")</script><b>urgente</b>';
    const respuesta = await reservar({ nota }).expect(201);

    const turno = await ds
      .getRepository(Turno)
      .findOneByOrFail({ id: (respuesta.body as ReservaRespuesta).reservaId });
    expect(turno.notaCliente).toBe(nota);

    // La API la devuelve en JSON, sin interpretarla; React la muestra como texto.
    const agenda = await api()
      .get(`/negocios/${negocio.id}/turnos`)
      .query({ fecha: FECHA })
      .set('Authorization', `Bearer ${firmarToken({ sub: IAM })}`)
      .expect(200)
      .expect('Content-Type', /application\/json/);
    expect((agenda.body as { notaCliente: string }[])[0].notaCliente).toBe(
      nota,
    );
  });

  it('rechaza un teléfono inválido o datos faltantes sin guardar nada (soporte de CP-S4-14 y CP-S4-15)', async () => {
    const antes = await contar();

    const telefono = await reservar({ telefono: '12345' }).expect(400);
    expect((telefono.body as ErrorRespuesta).campos).toEqual([
      expect.objectContaining({ campo: 'telefono' }),
    ]);

    const vacios = await reservar({ nombre: '  ', telefono: '' }).expect(400);
    expect(
      (vacios.body as ErrorRespuesta).campos?.map((c) => c.campo).sort(),
    ).toEqual(['nombre', 'telefono']);

    expect(await contar()).toEqual(antes);
  });

  it('CP-S4-16: dos reservas simultáneas del mismo horario crean un solo turno y la otra recibe los horarios actualizados', async () => {
    const [a, b] = await Promise.all([
      reservar({ telefono: '099 111 111' }),
      reservar({ telefono: '099 222 222' }),
    ]);
    const estados = [a.status, b.status].sort();
    expect(estados).toEqual([201, 409]);

    const rechazada = (a.status === 409 ? a : b).body as ErrorRespuesta;
    expect(rechazada.motivo).toBe('HORARIO_NO_DISPONIBLE');
    expect(rechazada.horarios).not.toContain('09:00');
    expect(rechazada.horarios).toContain('09:30');

    expect(
      await ds
        .getRepository(Turno)
        .countBy({ fecha: FECHA, horaInicio: '09:00' }),
    ).toBe(1);
    // La reserva rechazada no dejó cliente, consentimiento ni pago.
    expect(await contar()).toEqual({
      clientes: 1,
      turnos: 1,
      consentimientos: 1,
      pagos: 1,
    });
  });

  it('un cliente ya registrado con ese teléfono se reutiliza, sin duplicarlo (soporte de CP-S4-24 y CP-S4-25)', async () => {
    const existente = await ds.getRepository(Cliente).save({
      nombre: 'Ana Pérez',
      telefono: '+59899123456',
      negocioId: negocio.id,
    });

    const respuesta = await reservar({ telefono: '099 123 456' }).expect(201);

    expect(await ds.getRepository(Cliente).count()).toBe(1);
    const turno = await ds
      .getRepository(Turno)
      .findOneByOrFail({ id: (respuesta.body as ReservaRespuesta).reservaId });
    expect(turno.clienteId).toBe(existente.id);
  });

  it('con un teléfono registrado y otro nombre, no muestra datos del cliente ni sobrescribe su ficha (soporte de CP-S4-26)', async () => {
    await ds.getRepository(Cliente).save({
      nombre: 'María Gómez',
      telefono: '+59899123456',
      correo: 'maria@ejemplo.com',
      negocioId: negocio.id,
    });

    const respuesta = await reservar({ nombre: 'Ana' }).expect(201);

    expect(JSON.stringify(respuesta.body)).not.toMatch(/María|Gómez|maria@/);
    const ficha = await ds
      .getRepository(Cliente)
      .findOneByOrFail({ telefono: '+59899123456' });
    expect(ficha.nombre).toBe('María Gómez');
    const turno = await ds
      .getRepository(Turno)
      .findOneByOrFail({ id: (respuesta.body as ReservaRespuesta).reservaId });
    expect(turno.nombreInformado).toBe('Ana');
  });

  it('CP-S4-27: una reserva sin la cláusula aceptada no deja ningún cliente, turno ni dato personal', async () => {
    const antes = await contar();

    const respuesta = await reservar({ politicaId: undefined }).expect(400);
    expect((respuesta.body as ErrorRespuesta).campos).toEqual([
      expect.objectContaining({ campo: 'consentimiento' }),
    ]);

    expect(await contar()).toEqual(antes);
    expect(
      await ds.getRepository(Cliente).countBy({ telefono: '+59899123456' }),
    ).toBe(0);
  });

  it('no acepta la cláusula de usuarios como consentimiento de un cliente', async () => {
    await reservar({ politicaId: politicaUsuario.id }).expect(400);
    expect(await contar()).toEqual({
      clientes: 0,
      turnos: 0,
      consentimientos: 0,
      pagos: 0,
    });
  });

  it('sin Mercado Pago configurado, el pago en línea se rechaza y se ofrece efectivo, sin guardar nada', async () => {
    const respuesta = await reservar({
      metodoPago: MetodoPago.MERCADO_PAGO,
    }).expect(409);
    expect((respuesta.body as ErrorRespuesta).motivo).toBe(
      'PAGO_EN_LINEA_NO_DISPONIBLE',
    );
    expect(await contar()).toEqual({
      clientes: 0,
      turnos: 0,
      consentimientos: 0,
      pagos: 0,
    });
  });

  it(`limita a ${MAX_RESERVAS_WEB_POR_TELEFONO} los turnos futuros reservados por la web con un mismo teléfono; los manuales no cuentan`, async () => {
    for (const hora of ['09:00', '09:30', '10:00']) {
      await reservar({ horaInicio: hora }).expect(201);
    }
    const cliente = await ds
      .getRepository(Cliente)
      .findOneByOrFail({ telefono: '+59899123456' });
    // Un turno manual del mismo cliente no cuenta para el tope.
    await ds.getRepository(Turno).save({
      fecha: FECHA,
      horaInicio: '11:30',
      horaFin: '12:00',
      estado: EstadoTurno.CONFIRMADO,
      canal: Canal.MANUAL,
      negocioId: negocio.id,
      clienteId: cliente.id,
      servicioId: consulta.id,
    });

    const cuarta = await reservar({ horaInicio: '10:30' }).expect(409);
    expect((cuarta.body as ErrorRespuesta).motivo).toBe('LIMITE_RESERVAS');
    // Sin datos del titular del teléfono.
    expect((cuarta.body as ErrorRespuesta).message).not.toContain('Ana');
    // Otro teléfono sí puede reservar.
    await reservar({ horaInicio: '10:30', telefono: '099 999 999' }).expect(
      201,
    );
  });

  it('rechaza horarios pasados o fuera del horario de atención', async () => {
    await reservar({ fecha: sumarDias(HOY, -1) }).expect(400);
    await reservar({ fecha: sumarDias(HOY, 61) }).expect(400);
    const fuera = await reservar({ horaInicio: '11:45' }).expect(409);
    expect((fuera.body as ErrorRespuesta).motivo).toBe('HORARIO_NO_DISPONIBLE');
    expect(await contar()).toEqual({
      clientes: 0,
      turnos: 0,
      consentimientos: 0,
      pagos: 0,
    });
  });

  it(`limita a ${LIMITE_RESERVAS} reservas por minuto y por IP (RNF-11)`, async () => {
    const appLimitada = await crearAppDePrueba(ds);
    try {
      const enviar = () =>
        request(appLimitada.getHttpServer()).post(reservas()).send({});
      for (let i = 0; i < LIMITE_RESERVAS; i++) {
        await enviar().expect(400);
      }
      await enviar().expect(429);
    } finally {
      await appLimitada.close();
    }
  });
});
