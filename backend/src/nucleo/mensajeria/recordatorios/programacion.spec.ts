import { TipoMensajeTurno } from '../../entities/enums';
import { cancelacionPermitida } from '../bot/bot-formato';
import { recordatoriosDelTurno } from './programacion';

const { RECORDATORIO_24H, RECORDATORIO_2H } = TipoMensajeTurno;

describe('Programación de recordatorios (CU 10, RF-33, RF-34)', () => {
  it('CP-S5-50: un turno del 10/12 a las 15:00 tiene recordatorios el 09/12 a las 15:00 y el 10/12 a las 13:00', () => {
    expect(
      recordatoriosDelTurno(
        { fecha: '2026-12-10', hora: '15:00' },
        { fecha: '2026-12-01', hora: '09:00' },
      ),
    ).toEqual([
      {
        tipo: RECORDATORIO_24H,
        momento: { fecha: '2026-12-09', hora: '15:00' },
      },
      {
        tipo: RECORDATORIO_2H,
        momento: { fecha: '2026-12-10', hora: '13:00' },
      },
    ]);
  });

  it('CP-S5-51: un turno a las 00:30 tiene los dos recordatorios el día anterior, en hora local', () => {
    expect(
      recordatoriosDelTurno(
        { fecha: '2027-01-01', hora: '00:30' },
        { fecha: '2026-12-20', hora: '10:00' },
      ),
    ).toEqual([
      {
        tipo: RECORDATORIO_24H,
        momento: { fecha: '2026-12-31', hora: '00:30' },
      },
      {
        tipo: RECORDATORIO_2H,
        momento: { fecha: '2026-12-31', hora: '22:30' },
      },
    ]);
  });

  it('CP-S5-52: reservado con 10 horas de anticipación, solo corresponde el de 2 horas', () => {
    expect(
      recordatoriosDelTurno(
        { fecha: '2026-12-10', hora: '20:00' },
        { fecha: '2026-12-10', hora: '10:00' },
      ).map((r) => r.tipo),
    ).toEqual([RECORDATORIO_2H]);
  });

  it('CP-S5-53: reservado con 1 hora de anticipación, no corresponde ninguno', () => {
    expect(
      recordatoriosDelTurno(
        { fecha: '2026-12-10', hora: '11:00' },
        { fecha: '2026-12-10', hora: '10:00' },
      ),
    ).toEqual([]);
  });
});

describe('Cancelación por el cliente (RF-35)', () => {
  const ahora = { fecha: '2026-12-14', hora: '10:00' };

  it('CP-S5-60: un turno dentro de 24 horas (a 23 h 30 min) se puede cancelar', () => {
    expect(cancelacionPermitida('2026-12-15', '09:30', ahora)).toBe(true);
  });

  it('CP-S5-61: a exactamente 23 horas se puede cancelar', () => {
    expect(cancelacionPermitida('2026-12-15', '09:00', ahora)).toBe(true);
  });

  it('CP-S5-62: a 22 horas y 59 minutos se rechaza', () => {
    expect(cancelacionPermitida('2026-12-15', '08:59', ahora)).toBe(false);
  });

  it('CP-S5-63: un turno cuya hora ya pasó se rechaza', () => {
    expect(cancelacionPermitida('2026-12-14', '09:00', ahora)).toBe(false);
  });
});
