import { horariosLibres } from './horarios-libres';
import { ipDelCliente } from '../reservas/limite-peticiones';
import { sumarDias } from '../reservas/reserva-publica.service';

const LUNES = '2026-11-09';
const MARTES = '2026-11-10';

describe('Horarios libres del formulario de reserva (RF-29)', () => {
  it('CP-S4-06: con atención de 09:00 a 12:00 y un turno de 10:00 a 10:30, ofrece 09:00, 09:30, 10:30, 11:00 y 11:30', () => {
    const horario = { lunes: [{ inicio: '09:00', fin: '12:00' }] };
    const ocupados = [{ id: 't1', inicio: 600, fin: 630 }];

    expect(horariosLibres(horario, LUNES, 30, ocupados)).toEqual([
      '09:00',
      '09:30',
      '10:30',
      '11:00',
      '11:30',
    ]);
  });

  it('CP-S4-07: un hueco de 20 minutos no se ofrece para un servicio de 30', () => {
    const horario = { lunes: [{ inicio: '09:00', fin: '11:00' }] };
    // Turnos de 09:00 a 09:40 y de 10:00 a 11:00: queda libre 09:40 a 10:00.
    const ocupados = [
      { id: 't1', inicio: 540, fin: 580 },
      { id: 't2', inicio: 600, fin: 660 },
    ];

    expect(horariosLibres(horario, LUNES, 30, ocupados)).toEqual([]);
  });

  it('CP-S4-08: un día sin horario de atención no ofrece ningún horario', () => {
    const horario = { lunes: [{ inicio: '09:00', fin: '12:00' }] };

    expect(horariosLibres(horario, MARTES, 30, [])).toEqual([]);
  });

  it('ofrece también el horario en que termina un turno, para no dejar huecos', () => {
    const horario = { lunes: [{ inicio: '09:00', fin: '11:00' }] };
    // Turno de 09:00 a 09:20: en la grilla de 30 minutos quedaría 09:20 a 09:30 sin usar.
    const ocupados = [{ id: 't1', inicio: 540, fin: 560 }];

    expect(horariosLibres(horario, LUNES, 30, ocupados)).toEqual([
      '09:20',
      '09:30',
      '10:00',
      '10:30',
    ]);
  });

  it('recorre todas las franjas del día y no ofrece horarios anteriores a "desde"', () => {
    const horario = {
      lunes: [
        { inicio: '09:00', fin: '10:00' },
        { inicio: '14:00', fin: '15:00' },
      ],
    };

    expect(horariosLibres(horario, LUNES, 30, [], 9 * 60 + 31)).toEqual([
      '14:00',
      '14:30',
    ]);
  });

  it('suma días a una fecha sin depender de la zona horaria', () => {
    expect(sumarDias('2026-11-28', 60)).toBe('2027-01-27');
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('IP del cliente para el límite de pedidos (RNF-11)', () => {
  it('quita el puerto que agrega Azure y deja las demás IP como están', () => {
    expect(ipDelCliente('190.64.10.20:51234')).toBe('190.64.10.20');
    expect(ipDelCliente('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(ipDelCliente('::ffff:127.0.0.1')).toBe('::ffff:127.0.0.1');
    expect(ipDelCliente(undefined)).toBe('');
  });
});
