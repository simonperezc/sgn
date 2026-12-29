import { TipoHorario } from '../entities/enums';
import type { Profesional } from '../entities/profesional.entity';
import type { Franja } from '../negocios/negocio.validacion';
import { validarHorarioServicio } from '../servicios/servicio.validacion';
import {
  AgendaProfesional,
  asignarProfesional,
  horarioDelDia,
  horariosConLugar,
  sugerirEntreAgendas,
} from './agenda-profesionales';

const LUNES = '2027-01-04';
const SABADO = '2027-01-09';
const f = (inicio: string, fin: string): Franja => ({ inicio, fin });
const NEGOCIO = {
  horarioDisponible: Object.fromEntries(
    ['lunes', 'martes', 'miercoles', 'jueves', 'viernes'].map((dia) => [
      dia,
      [f('09:00', '12:00')],
    ]),
  ),
};
const SIN_HORARIO = { tipoHorario: TipoHorario.NEGOCIO, horario: null };

/** Horarios de 60 minutos de un profesional sin turnos. */
function horarios(
  servicio: Parameters<typeof horarioDelDia>[1],
  profesional: Pick<Profesional, 'horario'>,
  fecha: string,
): string[] {
  const agenda = {
    profesional: {} as Profesional,
    horario: horarioDelDia(NEGOCIO, servicio, profesional, fecha),
    ocupados: [],
  };
  return horariosConLugar([agenda], fecha, 60);
}

describe('Horario por capas (RF-103)', () => {
  it('CP-S6-66: el horario propio del servicio reemplaza al del negocio', () => {
    const sabados = {
      tipoHorario: TipoHorario.SEMANAL,
      horario: { sabado: [f('10:00', '12:00')] },
    };

    expect(horarios(sabados, { horario: null }, SABADO)).toEqual([
      '10:00',
      '11:00',
    ]);
    expect(horarios(sabados, { horario: null }, LUNES)).toEqual([]);
  });

  it('CP-S6-67: un servicio por fechas se ofrece solo en la fecha puntual', () => {
    const puntual = {
      tipoHorario: TipoHorario.FECHAS,
      horario: { [SABADO]: [f('15:00', '17:00')] },
    };

    expect(horarios(puntual, { horario: null }, SABADO)).toEqual([
      '15:00',
      '16:00',
    ]);
    expect(horarios(puntual, { horario: null }, '2027-01-16')).toEqual([]);
    expect(horarios(puntual, { horario: null }, LUNES)).toEqual([]);
  });

  it('CP-S6-68: con horario del servicio y del profesional, vale solo lo que coincide', () => {
    const servicio = {
      tipoHorario: TipoHorario.SEMANAL,
      horario: { lunes: [f('09:00', '13:00')] },
    };

    expect(
      horarios(servicio, { horario: { lunes: [f('11:00', '18:00')] } }, LUNES),
    ).toEqual(['11:00', '12:00']);
    // Un día que el profesional no atiende no se ofrece.
    expect(
      horarios(servicio, { horario: { martes: [f('09:00', '18:00')] } }, LUNES),
    ).toEqual([]);
  });

  it('CP-S6-69: sin horarios propios rige el del negocio', () => {
    expect(horarios(SIN_HORARIO, { horario: null }, LUNES)).toEqual([
      '09:00',
      '10:00',
      '11:00',
    ]);
    expect(horarios(SIN_HORARIO, { horario: null }, SABADO)).toEqual([]);
  });

  it('la coincidencia respeta cortes: solo queda lo común de cada franja', () => {
    const cortado = {
      tipoHorario: TipoHorario.SEMANAL,
      horario: { lunes: [f('08:00', '12:00'), f('14:00', '18:00')] },
    };
    expect(
      horarioDelDia(
        NEGOCIO,
        cortado,
        { horario: { lunes: [f('11:00', '15:00')] } },
        LUNES,
      ),
    ).toEqual({ lunes: [f('11:00', '12:00'), f('14:00', '15:00')] });
  });
});

describe('Asignación del turno (RF-102, RF-104)', () => {
  const agenda = (
    id: string,
    turnos: [number, number][],
    franjas = [f('09:00', '12:00')],
  ): AgendaProfesional => ({
    profesional: { id } as Profesional,
    horario: { lunes: franjas },
    ocupados: turnos.map(([inicio, fin], i) => ({
      id: `${id}-${i}`,
      inicio,
      fin,
    })),
  });
  const A_LAS_10 = { inicio: 600, fin: 660 };

  it('elige al que tiene menos turnos ese día y, si empatan, al primero', () => {
    const dosTurnos = agenda('a', [
      [540, 570],
      [570, 600],
    ]);
    const unTurno = agenda('b', [[540, 600]]);
    const otroConUno = agenda('c', [[660, 720]]);

    expect(
      asignarProfesional([dosTurnos, unTurno, otroConUno], LUNES, A_LAS_10),
    ).toEqual({ profesional: { id: 'b' } });
  });

  it('no asigna a quien está ocupado aunque tenga menos turnos', () => {
    const ocupado = agenda('a', [[600, 660]]);
    const libre = agenda('b', [
      [540, 570],
      [570, 600],
    ]);
    expect(asignarProfesional([ocupado, libre], LUNES, A_LAS_10)).toEqual({
      profesional: { id: 'b' },
    });
  });

  it('informa por qué no hay lugar', () => {
    const ocupado = agenda('a', [[600, 660]]);
    const fuera = agenda('b', [], [f('14:00', '18:00')]);

    expect(asignarProfesional([ocupado, fuera], LUNES, A_LAS_10)).toEqual({
      motivo: 'OCUPADO',
    });
    expect(asignarProfesional([fuera], LUNES, A_LAS_10)).toEqual({
      motivo: 'FUERA_DE_HORARIO',
    });
    expect(asignarProfesional([], LUNES, A_LAS_10)).toEqual({
      motivo: 'SIN_PROFESIONAL',
    });
  });

  it('sugiere los horarios más cercanos entre todas las agendas, sin repetir', () => {
    const uno = agenda('a', [[540, 660]]);
    const otro = agenda('b', [[600, 720]]);
    expect(sugerirEntreAgendas([uno, otro], LUNES, 60, 600)).toEqual([
      '09:00',
      '11:00',
    ]);
  });
});

describe('Validación del horario de un servicio (CP-S6-70)', () => {
  const error = (tipo: unknown, horario?: unknown) =>
    validarHorarioServicio(tipo, horario, '2027-01-05')?.mensaje;

  it('acepta horarios válidos', () => {
    expect(error('NEGOCIO')).toBeUndefined();
    expect(error('SEMANAL', { lunes: [f('09:00', '10:00')] })).toBeUndefined();
    expect(
      error('FECHAS', { '2027-01-05': [f('09:00', '10:00')] }),
    ).toBeUndefined();
  });

  it('rechaza tipos, días y fechas inválidos o vacíos', () => {
    expect(error('OTRO')).toContain('horario del servicio');
    expect(error('SEMANAL', {})).toContain('al menos un día');
    expect(error('FECHAS', {})).toContain('al menos una fecha');
    expect(error('FECHAS', { '2027-02-30': [] })).toContain('Revisá');
    expect(error('FECHAS', { '2027-01-06': [] })).toContain('una franja');
    expect(error('FECHAS', { '2027-01-04': [f('09:00', '10:00')] })).toBe(
      'La fecha 04/01/2027 ya pasó',
    );
  });
});
