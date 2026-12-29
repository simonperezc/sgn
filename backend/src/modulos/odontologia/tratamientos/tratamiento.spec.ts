import { EstadoTurno, ResultadoTurno } from '../../../nucleo/entities/enums';
import { EstadoTratamiento } from '../entities/enums';
import {
  calcularAvance,
  evaluarEstado,
  ocupaSesion,
  textoAvance,
} from './avance';
import { validarNombre, validarSesiones } from './tratamiento.validacion';

const turno = (
  resultado: ResultadoTurno | null,
  estado = EstadoTurno.CONFIRMADO,
) => ({ estado, resultado });
const REALIZADO = turno(ResultadoTurno.REALIZADO);
const NO_ASISTIO = turno(ResultadoTurno.NO_ASISTIO);
const CANCELADO = turno(null, EstadoTurno.CANCELADO);
const SIN_CERRAR = turno(null);

describe('Validación de tratamientos (RF-58)', () => {
  it('CP-S6-12: rechaza 0 sesiones, una cantidad negativa y un valor no numérico', () => {
    for (const invalida of [0, -1, 'cuatro']) {
      expect(validarSesiones(invalida)?.campo).toBe('sesionesPlanificadas');
    }
    for (const invalida of [1.5, NaN, '4', null, undefined, 201]) {
      expect(validarSesiones(invalida)).not.toBeNull();
    }
  });

  it('CP-S6-13: acepta 1 sesión, la cantidad mínima', () => {
    expect(validarSesiones(1)).toBeNull();
  });

  it('exige un nombre de hasta 100 caracteres', () => {
    expect(validarNombre('Ortodoncia')).toBeNull();
    for (const invalido of [undefined, '', '  ', 3, 'a'.repeat(101)]) {
      expect(validarNombre(invalido)?.campo).toBe('nombre');
    }
  });
});

describe('Avance de un tratamiento (RF-60)', () => {
  const avance = (...turnos: (typeof REALIZADO)[]) =>
    textoAvance(calcularAvance(turnos, 4));

  it('CP-S6-21: con 2 turnos realizados de 4, "sesión 2 de 4"', () => {
    expect(avance(REALIZADO, REALIZADO)).toBe('sesión 2 de 4');
  });

  it('CP-S6-22: sin turnos realizados, "0 de 4"', () => {
    expect(avance()).toBe('0 de 4');
  });

  it('CP-S6-23: con 4 turnos realizados, "4 de 4"', () => {
    expect(avance(REALIZADO, REALIZADO, REALIZADO, REALIZADO)).toBe(
      'sesión 4 de 4',
    );
  });

  it('CP-S6-24: un "no asistió", un cancelado y uno sin cerrar no cuentan', () => {
    expect(avance(REALIZADO, NO_ASISTIO, CANCELADO, SIN_CERRAR)).toBe(
      'sesión 1 de 4',
    );
  });

  it('un cancelado y un "no asistió" dejan lugar a otra sesión', () => {
    expect(
      [REALIZADO, SIN_CERRAR, NO_ASISTIO, CANCELADO].map(ocupaSesion),
    ).toEqual([true, true, false, false]);
  });
});

describe('Estado de un tratamiento', () => {
  const COMPLETO = { realizadas: 4, planificadas: 4 };

  it('CP-S6-47: con todas las sesiones y saldo 0, se finaliza', () => {
    expect(evaluarEstado(false, COMPLETO, 0)).toBe(
      EstadoTratamiento.FINALIZADO,
    );
  });

  it('CP-S6-48: con todas las sesiones y saldo pendiente, sigue en curso', () => {
    expect(evaluarEstado(false, COMPLETO, 1)).toBe(EstadoTratamiento.EN_CURSO);
  });

  it('CP-S6-49: con saldo 0 y sesiones sin realizar, sigue en curso', () => {
    expect(evaluarEstado(false, { ...COMPLETO, realizadas: 3 }, 0)).toBe(
      EstadoTratamiento.EN_CURSO,
    );
  });

  it('cancelado, no depende del avance', () => {
    expect(evaluarEstado(true, COMPLETO, 0)).toBe(EstadoTratamiento.CANCELADO);
  });
});
