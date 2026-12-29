import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ahoraEnUruguay } from '../../src/nucleo/agenda/disponibilidad';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import {
  Canal,
  EstadoTurno,
  Plantilla,
  ResultadoTurno,
} from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Servicio } from '../../src/nucleo/entities/servicio.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { sumarDias } from '../../src/nucleo/reservas/reserva-publica.service';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const HOY = ahoraEnUruguay().fecha;
const AYER = sumarDias(HOY, -1);
const MANANA = sumarDias(HOY, 1);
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
const IAM_DUENA = 'aaaaaaaa-0000-4000-8000-0000000000f1';
const IAM_DUENO_B = 'bbbbbbbb-0000-4000-8000-0000000000f2';
const IAM_EVA = 'cccccccc-0000-4000-8000-0000000000f3';
const IAM_LEO = 'dddddddd-0000-4000-8000-0000000000f4';
const PANELES_ODONTOLOGIA = [
  'servicios',
  'agenda',
  'clientes',
  'finanzas',
  'empleados',
  'tratamientos',
  'presupuestos',
  'historial-dental',
];

interface EmpleadoRespuesta {
  id: string;
  nombre: string;
  correo: string;
  paneles: string[] | null;
  panelesEfectivos: string[];
}

interface NegocioRespuesta {
  id: string;
  nombre: string;
  rol: 'DUENO' | 'EMPLEADO';
  paneles: string[];
}

describe('Empleados y permisos por panel (CU 13)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocioA: Negocio;
  let negocioB: Negocio;
  let negocioDeEva: Negocio;
  let consulta: Servicio;

  const api = () => request(app.getHttpServer());
  const auth = (sub: string) => `Bearer ${firmarToken({ sub })}`;
  const rutaEmpleados = (negocio = negocioA) =>
    `/negocios/${negocio.id}/empleados`;

  /** El dueño agrega a un empleado por correo (RF-52). */
  async function agregar(
    correo: string,
    paneles?: string[],
  ): Promise<EmpleadoRespuesta> {
    const respuesta = await api()
      .post(rutaEmpleados())
      .set('Authorization', auth(IAM_DUENA))
      .send(paneles ? { correo, paneles } : { correo })
      .expect(201);
    return respuesta.body as EmpleadoRespuesta;
  }

  function cambiarPaneles(empleadoId: string, paneles: string[] | null) {
    return api()
      .patch(`${rutaEmpleados()}/${empleadoId}`)
      .set('Authorization', auth(IAM_DUENA))
      .send({ paneles });
  }

  function cambiarDefecto(paneles: string[], sub = IAM_DUENA) {
    return api()
      .put(`${rutaEmpleados()}/paneles-defecto`)
      .set('Authorization', auth(sub))
      .send({ paneles });
  }

  /** Una petición como un usuario dado. */
  const como = (sub: string) => ({
    get: (ruta: string) => api().get(ruta).set('Authorization', auth(sub)),
    post: (ruta: string, datos: object = {}) =>
      api().post(ruta).set('Authorization', auth(sub)).send(datos),
    patch: (ruta: string, datos: object = {}) =>
      api().patch(ruta).set('Authorization', auth(sub)).send(datos),
    put: (ruta: string, datos: object = {}) =>
      api().put(ruta).set('Authorization', auth(sub)).send(datos),
    delete: (ruta: string) =>
      api().delete(ruta).set('Authorization', auth(sub)),
  });

  async function negocioComo(sub: string, negocio = negocioA) {
    const respuesta = await como(sub)
      .get(`/negocios/${negocio.id}`)
      .expect(200);
    return respuesta.body as NegocioRespuesta;
  }

  async function guardarCliente(nombre = 'Ana', telefono = '+59899123456') {
    return ds
      .getRepository(Cliente)
      .save({ nombre, telefono, negocioId: negocioA.id });
  }

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    const [duena, duenoB, eva] = await ds.getRepository(Usuario).save([
      { idIAM: IAM_DUENA, nombre: 'Florencia', correo: 'flor@ejemplo.com' },
      { idIAM: IAM_DUENO_B, nombre: 'Bruno', correo: 'bruno@ejemplo.com' },
      // Guardado con mayúsculas, como puede venir de Cognito (CP-S5-04).
      { idIAM: IAM_EVA, nombre: 'Eva', correo: 'Eva@Correo.com' },
      { idIAM: IAM_LEO, nombre: 'Leo', correo: 'leo@correo.com' },
    ]);
    [negocioA, negocioB, negocioDeEva] = await ds.getRepository(Negocio).save([
      {
        nombre: 'Consultorio A',
        plantilla: Plantilla.ODONTOLOGIA,
        horarioDisponible: HORARIO,
        propietarioId: duena.id,
      },
      {
        nombre: 'Consultorio B',
        plantilla: Plantilla.NUTRICION,
        horarioDisponible: HORARIO,
        propietarioId: duenoB.id,
      },
      {
        nombre: 'Estudio de Eva',
        plantilla: Plantilla.GENERICO,
        horarioDisponible: HORARIO,
        propietarioId: eva.id,
      },
    ]);
    consulta = await ds.getRepository(Servicio).save({
      nombre: 'Consulta',
      duracionMin: 30,
      precio: '1500.00',
      negocioId: negocioA.id,
    });
    app = await crearAppDePrueba(ds);
  });

  afterAll(async () => {
    await app.close();
    await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(
      'TRUNCATE "empleado", "movimiento_financiero", "pago", "turno", "cliente" CASCADE',
    );
    await ds
      .getRepository(Negocio)
      .update(negocioA.id, { panelesEmpleadoDefecto: ['agenda'] });
  });

  describe('Alta de empleado (RF-52)', () => {
    it('CP-S5-01: con el correo de un usuario registrado, lo vincula al negocio', async () => {
      const empleado = await agregar('eva@correo.com');

      expect(empleado).toMatchObject({
        nombre: 'Eva',
        correo: 'Eva@Correo.com',
        paneles: null,
        panelesEfectivos: ['agenda'],
      });
      const panel = await como(IAM_DUENA).get(rutaEmpleados()).expect(200);
      expect(
        (panel.body as { empleados: EmpleadoRespuesta[] }).empleados,
      ).toEqual([expect.objectContaining({ id: empleado.id, nombre: 'Eva' })]);
    });

    it('CP-S5-02: con un correo sin cuenta, avisa que no existe, sugiere registrarse y no crea el vínculo', async () => {
      const respuesta = await como(IAM_DUENA)
        .post(rutaEmpleados(), { correo: 'nadie@correo.com' })
        .expect(404);

      expect((respuesta.body as { message: string }).message).toMatch(
        /No hay una cuenta con ese correo\. Pedile que se registre/,
      );
      expect(await ds.getRepository(Empleado).count()).toBe(0);
    });

    it('CP-S5-03: un texto que no es un correo se rechaza con un mensaje claro y no crea el vínculo', async () => {
      const respuesta = await como(IAM_DUENA)
        .post(rutaEmpleados(), { correo: 'eva arroba correo' })
        .expect(400);

      expect((respuesta.body as { campos: unknown[] }).campos).toEqual([
        {
          campo: 'correo',
          mensaje:
            'Ingresá un correo electrónico válido, por ejemplo ana@correo.com',
        },
      ]);
      expect(await ds.getRepository(Empleado).count()).toBe(0);
    });

    it('CP-S5-04: encuentra la cuenta aunque el correo se escriba con otras mayúsculas o con espacios', async () => {
      const empleado = await agregar('  EVA@correo.COM ');

      expect(empleado.nombre).toBe('Eva');
    });

    it('CP-S5-05: si ya es empleado, lo informa y no crea un vínculo duplicado', async () => {
      await agregar('eva@correo.com');

      const respuesta = await como(IAM_DUENA)
        .post(rutaEmpleados(), { correo: 'Eva@Correo.com' })
        .expect(409);

      expect((respuesta.body as { message: string }).message).toBe(
        'Esa persona ya es empleada del negocio.',
      );
      expect(await ds.getRepository(Empleado).count()).toBe(1);
    });

    it('el dueño no puede agregarse como empleado de su propio negocio', async () => {
      await como(IAM_DUENA)
        .post(rutaEmpleados(), { correo: 'flor@ejemplo.com' })
        .expect(409);

      expect(await ds.getRepository(Empleado).count()).toBe(0);
    });

    it('rechaza paneles que no se pueden asignar, como el de empleados', async () => {
      const respuesta = await como(IAM_DUENA)
        .post(rutaEmpleados(), {
          correo: 'eva@correo.com',
          paneles: ['agenda', 'empleados'],
        })
        .expect(400);

      expect(
        (respuesta.body as { campos: { campo: string }[] }).campos,
      ).toEqual([expect.objectContaining({ campo: 'paneles' })]);
      expect(await ds.getRepository(Empleado).count()).toBe(0);
    });
  });

  describe('Permisos por defecto e individuales (RF-54, RF-55)', () => {
    it('CP-S5-06: el dueño guarda los paneles por defecto del negocio', async () => {
      const respuesta = await cambiarDefecto(['clientes', 'agenda']).expect(
        200,
      );

      expect(respuesta.body).toMatchObject({
        panelesDefecto: ['agenda', 'clientes'],
      });
      expect(
        (await ds.getRepository(Negocio).findOneByOrFail({ id: negocioA.id }))
          .panelesEmpleadoDefecto,
      ).toEqual(['agenda', 'clientes']);
    });

    it('CP-S5-07: un empleado nuevo sin permisos individuales recibe los por defecto (agenda y clientes)', async () => {
      await cambiarDefecto(['agenda', 'clientes']).expect(200);

      const empleado = await agregar('eva@correo.com');

      expect(empleado.panelesEfectivos).toEqual(['agenda', 'clientes']);
      expect((await negocioComo(IAM_EVA)).paneles).toEqual([
        'agenda',
        'clientes',
      ]);
    });

    it('CP-S5-08: con paneles individuales (agenda y finanzas), el empleado ve solo esos', async () => {
      const empleado = await agregar('eva@correo.com');

      const respuesta = await cambiarPaneles(empleado.id, [
        'finanzas',
        'agenda',
      ]).expect(200);

      expect(respuesta.body).toMatchObject({
        paneles: ['agenda', 'finanzas'],
        panelesEfectivos: ['agenda', 'finanzas'],
      });
      expect((await negocioComo(IAM_EVA)).paneles).toEqual([
        'agenda',
        'finanzas',
      ]);
    });

    it('CP-S5-09: cambiar los por defecto afecta al empleado que los usa y no al que tiene permisos individuales', async () => {
      const eva = await agregar('eva@correo.com');
      await agregar('leo@correo.com');
      await cambiarPaneles(eva.id, ['finanzas']).expect(200);

      await cambiarDefecto(['agenda', 'clientes', 'servicios']).expect(200);

      expect((await negocioComo(IAM_EVA)).paneles).toEqual(['finanzas']);
      expect((await negocioComo(IAM_LEO)).paneles).toEqual([
        'servicios',
        'agenda',
        'clientes',
      ]);
    });

    it('con paneles en null, el empleado vuelve a usar los por defecto', async () => {
      const eva = await agregar('eva@correo.com', ['finanzas']);

      const respuesta = await cambiarPaneles(eva.id, null).expect(200);

      expect(respuesta.body).toMatchObject({
        paneles: null,
        panelesEfectivos: ['agenda'],
      });
    });
  });

  describe('Acceso del empleado (RNF-6)', () => {
    it('CP-S5-10: con permiso solo para la agenda, el empleado ve únicamente ese panel', async () => {
      await agregar('eva@correo.com', ['agenda']);

      const negocio = await negocioComo(IAM_EVA);

      expect(negocio).toMatchObject({ rol: 'EMPLEADO', paneles: ['agenda'] });
      await como(IAM_EVA)
        .get(`/negocios/${negocioA.id}/turnos?fecha=${MANANA}`)
        .expect(200);
      await como(IAM_EVA).get(`/negocios/${negocioA.id}/clientes`).expect(403);
      await como(IAM_EVA)
        .post(`/negocios/${negocioA.id}/servicios`, {
          nombre: 'Blanqueamiento',
          duracionMin: 60,
        })
        .expect(403);
    });

    it('CP-S5-11: sin permiso de finanzas, el backend rechaza la consulta de movimientos y no devuelve datos', async () => {
      await agregar('eva@correo.com', ['agenda']);

      const respuesta = await como(IAM_EVA)
        .get(`/negocios/${negocioA.id}/finanzas/resumen`)
        .expect(403);

      expect(respuesta.body).not.toHaveProperty('movimientos');
      expect(respuesta.body).toMatchObject({
        message: 'No tenés permiso para este panel',
      });
    });

    it('CP-S5-12: un empleado no puede agregar, dar de baja ni cambiar permisos: solo el dueño gestiona empleados', async () => {
      await agregar('eva@correo.com', [
        'servicios',
        'agenda',
        'clientes',
        'finanzas',
      ]);
      const leo = await agregar('leo@correo.com');
      const evaComo = como(IAM_EVA);

      await evaComo.get(rutaEmpleados()).expect(403);
      await evaComo
        .post(rutaEmpleados(), { correo: 'x@correo.com' })
        .expect(403);
      await evaComo.delete(`${rutaEmpleados()}/${leo.id}`).expect(403);
      await evaComo
        .patch(`${rutaEmpleados()}/${leo.id}`, { paneles: ['finanzas'] })
        .expect(403);
      await cambiarDefecto(['finanzas'], IAM_EVA).expect(403);
      expect(await ds.getRepository(Empleado).count()).toBe(2);
      expect(
        (await ds.getRepository(Empleado).findOneByOrFail({ id: leo.id }))
          .paneles,
      ).toBeNull();
    });

    it('CP-S5-13: si el dueño quita el permiso de finanzas, la siguiente petición con la misma sesión se rechaza', async () => {
      const eva = await agregar('eva@correo.com', ['finanzas']);
      const sesion = auth(IAM_EVA);
      const resumen = () =>
        api()
          .get(`/negocios/${negocioA.id}/finanzas/resumen`)
          .set('Authorization', sesion);
      await resumen().expect(200);

      await cambiarPaneles(eva.id, ['agenda']).expect(200);

      await resumen().expect(403);
    });

    it('CP-S5-14: con permiso de agenda, el empleado busca al cliente y crea un turno igual que el dueño', async () => {
      await agregar('eva@correo.com', ['agenda']);
      const ana = await guardarCliente();
      const evaComo = como(IAM_EVA);

      const servicios = await evaComo
        .get(`/negocios/${negocioA.id}/servicios`)
        .expect(200);
      const busqueda = await evaComo
        .get(`/negocios/${negocioA.id}/clientes?telefono=099123456`)
        .expect(200);
      const turno = await evaComo
        .post(`/negocios/${negocioA.id}/turnos`, {
          clienteId: (busqueda.body as { id: string }[])[0].id,
          servicioId: (servicios.body as { id: string }[])[0].id,
          fecha: MANANA,
          horaInicio: '10:00',
        })
        .expect(201);

      expect(turno.body).toMatchObject({
        estado: EstadoTurno.CONFIRMADO,
        canal: Canal.MANUAL,
        cliente: { id: ana.id },
        servicio: { id: consulta.id },
      });
    });

    it('CP-S5-15: sin permiso de clientes, el backend no devuelve la ficha, el historial ni las notas de cierre', async () => {
      await agregar('eva@correo.com', ['agenda']);
      const ana = await guardarCliente();
      await ds.getRepository(Turno).save({
        fecha: AYER,
        horaInicio: '10:00',
        horaFin: '10:30',
        estado: EstadoTurno.CONFIRMADO,
        canal: Canal.MANUAL,
        resultado: ResultadoTurno.REALIZADO,
        notaCierre: 'Caries en pieza 16',
        fechaCierre: new Date(),
        negocioId: negocioA.id,
        clienteId: ana.id,
        servicioId: consulta.id,
      });

      const respuesta = await como(IAM_EVA)
        .get(`/negocios/${negocioA.id}/clientes/${ana.id}`)
        .expect(403);

      expect(JSON.stringify(respuesta.body)).not.toMatch(/historial|Caries/);
    });
  });

  describe('Negocios propios y donde se trabaja (RF-56)', () => {
    it('CP-S5-16: el listado separa los negocios propios de aquellos donde el usuario es empleado', async () => {
      await agregar('eva@correo.com', ['agenda']);

      const respuesta = await como(IAM_EVA).get('/negocios').expect(200);

      expect(respuesta.body).toEqual([
        expect.objectContaining({ id: negocioDeEva.id, rol: 'DUENO' }),
        expect.objectContaining({
          id: negocioA.id,
          rol: 'EMPLEADO',
          paneles: ['agenda'],
        }),
      ]);
    });

    it('CP-S5-17: en su negocio ve todos los paneles como dueño; donde es empleado, solo la agenda', async () => {
      await agregar('eva@correo.com', ['agenda']);

      expect(await negocioComo(IAM_EVA, negocioDeEva)).toMatchObject({
        rol: 'DUENO',
        paneles: ['servicios', 'agenda', 'clientes', 'finanzas', 'empleados'],
      });
      expect(await negocioComo(IAM_EVA)).toMatchObject({
        rol: 'EMPLEADO',
        paneles: ['agenda'],
      });
      await como(IAM_EVA)
        .get(`/negocios/${negocioDeEva.id}/finanzas/resumen`)
        .expect(200);
      await como(IAM_EVA)
        .get(`/negocios/${negocioA.id}/finanzas/resumen`)
        .expect(403);
    });

    it('el dueño sigue viendo todos los paneles de su plantilla', async () => {
      expect(await negocioComo(IAM_DUENA)).toMatchObject({
        rol: 'DUENO',
        paneles: PANELES_ODONTOLOGIA,
      });
    });
  });

  describe('Baja de empleado (RF-53)', () => {
    it('CP-S5-18: el negocio desaparece del listado del empleado desvinculado', async () => {
      const eva = await agregar('eva@correo.com');

      await como(IAM_DUENA).delete(`${rutaEmpleados()}/${eva.id}`).expect(204);

      const respuesta = await como(IAM_EVA).get('/negocios').expect(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ id: negocioDeEva.id, rol: 'DUENO' }),
      ]);
    });

    it('CP-S5-19: con el token todavía vigente, el empleado desvinculado ya no accede a los datos del negocio', async () => {
      const eva = await agregar('eva@correo.com', ['agenda', 'clientes']);
      const sesion = auth(IAM_EVA);
      await api()
        .get(`/negocios/${negocioA.id}`)
        .set('Authorization', sesion)
        .expect(200);

      await como(IAM_DUENA).delete(`${rutaEmpleados()}/${eva.id}`).expect(204);

      await api()
        .get(`/negocios/${negocioA.id}`)
        .set('Authorization', sesion)
        .expect(403);
      await api()
        .get(`/negocios/${negocioA.id}/turnos?fecha=${MANANA}`)
        .set('Authorization', sesion)
        .expect(403);
    });

    it('CP-S5-20: los turnos y clientes que creó el empleado se conservan al desvincularlo', async () => {
      const eva = await agregar('eva@correo.com', ['agenda']);
      const turno = await como(IAM_EVA)
        .post(`/negocios/${negocioA.id}/turnos`, {
          clienteNuevo: { nombre: 'Bruno', telefono: '091 234 567' },
          servicioId: consulta.id,
          fecha: MANANA,
          horaInicio: '11:00',
        })
        .expect(201);

      // Desde el Sprint 6 (RF-107), un turno futuro se reasigna antes de la baja.
      await como(IAM_DUENA)
        .patch(
          `/negocios/${negocioA.id}/turnos/${(turno.body as { id: string }).id}`,
          { profesionalId: null },
        )
        .expect(200);
      await como(IAM_DUENA).delete(`${rutaEmpleados()}/${eva.id}`).expect(204);

      const agenda = await como(IAM_DUENA)
        .get(`/negocios/${negocioA.id}/turnos?fecha=${MANANA}`)
        .expect(200);
      expect(agenda.body).toEqual([
        expect.objectContaining({ id: (turno.body as { id: string }).id }),
      ]);
      expect(
        await ds
          .getRepository(Cliente)
          .countBy({ negocioId: negocioA.id, nombre: 'Bruno' }),
      ).toBe(1);
    });

    it('dar de baja un empleado de otro negocio responde 404', async () => {
      const respuesta = await como(IAM_DUENO_B)
        .post(rutaEmpleados(negocioB), { correo: 'leo@correo.com' })
        .expect(201);

      await como(IAM_DUENA)
        .delete(
          `${rutaEmpleados()}/${(respuesta.body as EmpleadoRespuesta).id}`,
        )
        .expect(404);
      expect(await ds.getRepository(Empleado).count()).toBe(1);
    });
  });

  describe('Aislamiento entre negocios (RNF-7)', () => {
    it('CP-S5-21: un empleado del negocio A no obtiene datos del negocio B', async () => {
      await agregar('eva@correo.com', [
        'servicios',
        'agenda',
        'clientes',
        'finanzas',
      ]);
      const evaComo = como(IAM_EVA);

      for (const ruta of [
        `/negocios/${negocioB.id}`,
        `/negocios/${negocioB.id}/turnos?fecha=${MANANA}`,
        `/negocios/${negocioB.id}/clientes`,
        `/negocios/${negocioB.id}/finanzas/resumen`,
      ]) {
        const respuesta = await evaComo.get(ruta).expect(403);
        expect(respuesta.body).toMatchObject({
          message: 'No tenés acceso a este negocio',
        });
      }
    });

    it('los datos del negocio, la foto y el horario solo los cambia el dueño', async () => {
      await agregar('eva@correo.com', [
        'servicios',
        'agenda',
        'clientes',
        'finanzas',
      ]);

      await como(IAM_EVA)
        .patch(`/negocios/${negocioA.id}`, { nombre: 'Otro nombre' })
        .expect(403);
      await como(IAM_EVA).put(`/negocios/${negocioA.id}/foto`).expect(403);
      expect(
        (await ds.getRepository(Negocio).findOneByOrFail({ id: negocioA.id }))
          .nombre,
      ).toBe('Consultorio A');
    });
  });
});
