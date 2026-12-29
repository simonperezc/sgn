import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ConsentimientoInformado } from '../../src/consentimiento/entities/consentimiento-informado.entity';
import {
  DestinatarioPolitica,
  PoliticaPrivacidad,
} from '../../src/consentimiento/entities/politica-privacidad.entity';
import { AntecedenteClinico } from '../../src/modulos/odontologia/entities/antecedente-clinico.entity';
import { TipoAntecedente } from '../../src/modulos/odontologia/entities/enums';
import { Cliente } from '../../src/nucleo/entities/cliente.entity';
import { Empleado } from '../../src/nucleo/entities/empleado.entity';
import { Plantilla } from '../../src/nucleo/entities/enums';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { firmarToken } from '../utils/tokens-cognito';
import { crearAppDePrueba } from './app-prueba';
import { prepararBaseDePrueba } from './base-datos';

const DUENA = 'aaaaaaaa-0000-4000-8000-000000000601';
const OTRO = 'bbbbbbbb-0000-4000-8000-000000000602';
const EVA = 'cccccccc-0000-4000-8000-000000000603';
const PENICILINA = {
  tipo: TipoAntecedente.ALERGIA,
  descripcion: 'Alergia a la penicilina',
};
const HIPERTENSION = {
  tipo: TipoAntecedente.CONDICION_PREEXISTENTE,
  descripcion: 'Hipertensión',
};

interface Antecedente {
  id: string;
  tipo: TipoAntecedente;
  descripcion: string;
  vigente: boolean;
}

describe('Antecedentes clínicos (CU 14, RF-57)', () => {
  let ds: DataSource;
  let app: INestApplication<App>;
  let negocio: Negocio;
  let ajeno: Negocio;
  let paciente: Cliente;

  function pedir(
    sub: string,
    metodo: 'get' | 'post' | 'patch',
    ruta: string,
    datos?: object,
    negocioId = negocio.id,
  ) {
    return request(app.getHttpServer())
      [metodo](`/negocios/${negocioId}/odontologia/${ruta}`)
      .set('Authorization', `Bearer ${firmarToken({ sub })}`)
      .send(datos);
  }
  const consentir = (datos: object = { aceptado: true }) =>
    pedir(DUENA, 'post', `${fichaDe()}/consentimiento`, datos);
  const fichaDe = (id = paciente.id) => `pacientes/${id}`;
  const registrar = (datos: object, sub = DUENA) =>
    pedir(sub, 'post', `${fichaDe()}/antecedentes`, datos);
  const corregir = (id: string, datos: object) =>
    pedir(DUENA, 'patch', `${fichaDe()}/antecedentes/${id}`, datos);

  async function antecedentes(): Promise<Antecedente[]> {
    const body = (await pedir(DUENA, 'get', fichaDe()).expect(200))
      .body as unknown;
    return (body as { antecedentes: Antecedente[] }).antecedentes;
  }
  const guardados = () => ds.getRepository(AntecedenteClinico).count();

  beforeAll(async () => {
    ds = await prepararBaseDePrueba();
    app = await crearAppDePrueba(ds);
  });

  beforeEach(async () => {
    await ds.query('TRUNCATE "usuario" CASCADE');
    const [duena, otro, eva] = await ds.getRepository(Usuario).save([
      { idIAM: DUENA, nombre: 'Florencia', correo: 'f@x.com' },
      { idIAM: OTRO, nombre: 'Otro', correo: 'o@x.com' },
      { idIAM: EVA, nombre: 'Eva', correo: 'eva@x.com' },
    ]);
    [negocio, ajeno] = await ds.getRepository(Negocio).save([
      {
        nombre: 'Consultorio',
        plantilla: Plantilla.ODONTOLOGIA,
        propietarioId: duena.id,
      },
      {
        nombre: 'Otro consultorio',
        plantilla: Plantilla.ODONTOLOGIA,
        propietarioId: otro.id,
      },
    ]);
    await ds.getRepository(Empleado).save({
      negocioId: negocio.id,
      usuarioId: eva.id,
      paneles: ['agenda', 'clientes'],
    });
    paciente = await ds.getRepository(Cliente).save({
      nombre: 'Ana',
      telefono: '+59899123456',
      notas: 'Prefiere la mañana',
      negocioId: negocio.id,
    });
    await consentir().expect(200);
  });

  afterAll(async () => {
    await app?.close();
    await ds?.destroy();
  });

  it('CP-S6-01: registra una alergia y figura en la ficha del paciente', async () => {
    await registrar(PENICILINA).expect(201);

    expect(await antecedentes()).toMatchObject([
      { ...PENICILINA, vigente: true },
    ]);
  });

  it('CP-S6-02: registra una condición preexistente', async () => {
    await registrar(HIPERTENSION).expect(201);

    expect(await antecedentes()).toMatchObject([HIPERTENSION]);
  });

  it('CP-S6-03: la ficha lista todos los antecedentes', async () => {
    await registrar(PENICILINA).expect(201);
    await registrar(HIPERTENSION).expect(201);

    expect(await antecedentes()).toMatchObject([HIPERTENSION, PENICILINA]);
  });

  it('CP-S6-04: sin antecedentes, la ficha responde una lista vacía', async () => {
    const body = (await pedir(DUENA, 'get', fichaDe()).expect(200))
      .body as unknown;

    expect(body).toEqual({
      id: paciente.id,
      nombre: 'Ana',
      consentimientoSalud: expect.any(String) as unknown,
      antecedentes: [],
      tratamientos: [],
    });
  });

  it.each([
    [
      'CP-S6-05: sin descripción',
      { ...PENICILINA, descripcion: ' ' },
      'descripcion',
    ],
    ['CP-S6-06: sin tipo', { descripcion: 'Alergia' }, 'tipo'],
  ])('%s indica el campo y no guarda', async (_caso, datos, campo) => {
    const body = (await registrar(datos).expect(400)).body as unknown;

    expect((body as { campos: { campo: string }[] }).campos).toMatchObject([
      { campo },
    ]);
    expect(await guardados()).toBe(0);
  });

  it('CP-S6-07: la descripción se guarda cifrada en la base', async () => {
    await registrar(PENICILINA).expect(201);

    const [fila] = await ds.query<{ descripcion: string }[]>(
      'SELECT "descripcion" FROM "antecedente_clinico"',
    );
    expect(fila.descripcion).toMatch(/^v1:/);
    expect(fila.descripcion).not.toContain('penicilina');
  });

  it('CP-S6-08: el usuario de otro negocio no accede a los antecedentes', async () => {
    const body = (await registrar(PENICILINA).expect(201)).body as unknown;
    const { id } = body as Antecedente;

    await pedir(OTRO, 'get', fichaDe()).expect(403);
    // Tampoco pidiendo ese paciente desde su propio negocio.
    await pedir(OTRO, 'get', fichaDe(), undefined, ajeno.id).expect(404);
    const alta = `${fichaDe()}/antecedentes`;
    await pedir(OTRO, 'post', alta, HIPERTENSION, ajeno.id).expect(404);
    await pedir(
      OTRO,
      'patch',
      `${alta}/${id}`,
      { vigente: false },
      ajeno.id,
    ).expect(404);
    expect(await antecedentes()).toMatchObject([
      { ...PENICILINA, vigente: true },
    ]);
  });

  it('CP-S6-09: un empleado sin el panel no accede; con el panel, sí', async () => {
    await pedir(EVA, 'get', fichaDe()).expect(403);
    await pedir(EVA, 'get', 'pacientes').expect(403);
    await registrar(PENICILINA, EVA).expect(403);
    expect(await guardados()).toBe(0);

    await ds
      .getRepository(Empleado)
      .update({ negocioId: negocio.id }, { paneles: ['tratamientos'] });

    await registrar(PENICILINA, EVA).expect(201);
    const body = (await pedir(EVA, 'get', 'pacientes').expect(200))
      .body as unknown;
    // Sin el teléfono ni las notas, que son del panel de clientes.
    expect(body).toEqual([{ id: paciente.id, nombre: 'Ana' }]);
  });

  describe('Consentimiento para los datos de salud', () => {
    const vaciar = () => ds.query('DELETE FROM "consentimiento_informado"');
    const consentimiento = async () => {
      const body = (await pedir(DUENA, 'get', fichaDe()).expect(200))
        .body as unknown;
      return (body as { consentimientoSalud: string | null })
        .consentimientoSalud;
    };
    const aceptar = async (version: string) =>
      ds.getRepository(ConsentimientoInformado).save({
        clienteId: paciente.id,
        politicaId: (
          await ds.getRepository(PoliticaPrivacidad).findOneByOrFail({
            destinatario: DestinatarioPolitica.CLIENTE,
            version,
          })
        ).id,
      });

    it('sin consentimiento no guarda antecedentes ni tratamientos', async () => {
      await vaciar();

      expect(await consentimiento()).toBeNull();
      const respuesta = await registrar(PENICILINA).expect(409);
      expect(respuesta.body).toMatchObject({ motivo: 'SIN_CONSENTIMIENTO' });
      await pedir(DUENA, 'post', `${fichaDe()}/tratamientos`, {
        nombre: 'Ortodoncia',
        sesionesPlanificadas: 4,
      }).expect(409);
      expect(await guardados()).toBe(0);
    });

    it('al registrarlo queda la versión vigente, la fecha y quién lo registró, una sola vez', async () => {
      await vaciar();
      await consentir({}).expect(400);
      await consentir().expect(200);
      await consentir().expect(200);

      const registros = await ds.getRepository(ConsentimientoInformado).find({
        relations: { politica: true, registradoPor: true },
      });
      expect(registros).toMatchObject([
        {
          clienteId: paciente.id,
          politica: { version: '1.1' },
          registradoPor: { nombre: 'Florencia' },
        },
      ]);
      await registrar(PENICILINA).expect(201);
    });

    it('vale el que aceptó al reservar con la cláusula 1.1, pero no el de la 1.0', async () => {
      await vaciar();
      await aceptar('1.0');
      expect(await consentimiento()).toBeNull();

      await aceptar('1.1');
      expect(await consentimiento()).not.toBeNull();
      await registrar(PENICILINA).expect(201);
    });
  });

  it('un antecedente se corrige y se marca como no vigente, y nunca se borra', async () => {
    const body = (await registrar(PENICILINA).expect(201)).body as unknown;
    const { id } = body as Antecedente;
    await registrar(HIPERTENSION).expect(201);
    const [reciente] = await antecedentes();

    await corregir(id, { descripcion: ' Alergia a la amoxicilina ' }).expect(
      200,
    );
    await corregir(reciente.id, { vigente: false }).expect(200);

    // Los vigentes van primero, aunque sean más antiguos.
    expect(await antecedentes()).toMatchObject([
      { id, descripcion: 'Alergia a la amoxicilina', vigente: true },
      { id: reciente.id, ...HIPERTENSION, vigente: false },
    ]);
    await corregir(id, { descripcion: '' }).expect(400);
    await corregir(id, { vigente: null }).expect(400);
    expect((await antecedentes())[0].descripcion).toBe(
      'Alergia a la amoxicilina',
    );
  });
});
