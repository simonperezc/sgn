import { aHora, aMinutos } from '../../agenda/disponibilidad';
import { TipoMensajeTurno } from '../../entities/enums';

/** Fecha y hora locales del negocio (Uruguay). */
export interface Momento {
  fecha: string;
  hora: string;
}

export type TipoRecordatorio =
  TipoMensajeTurno.RECORDATORIO_24H | TipoMensajeTurno.RECORDATORIO_2H;

/** RF-33 y RF-34: anticipación de cada recordatorio, en minutos. */
export const ANTICIPACION_MIN: Record<TipoRecordatorio, number> = {
  [TipoMensajeTurno.RECORDATORIO_24H]: 24 * 60,
  [TipoMensajeTurno.RECORDATORIO_2H]: 2 * 60,
};

/**
 * Margen para enviar un recordatorio atrasado, por ejemplo si el servidor
 * estuvo detenido. Pasado ese margen ya no se envía.
 */
export const TOLERANCIA_MIN = 15;

function aMinutosAbsolutos({ fecha, hora }: Momento): number {
  return Date.parse(`${fecha}T00:00:00Z`) / 60_000 + aMinutos(hora.slice(0, 5));
}

function desdeMinutosAbsolutos(total: number): Momento {
  const dia = Math.floor(total / 1440);
  return {
    fecha: new Date(dia * 86_400_000).toISOString().slice(0, 10),
    hora: aHora(total - dia * 1440),
  };
}

/** Resta minutos a una fecha y hora locales (CP-S5-51: cruza el día). */
export function restarMinutos(momento: Momento, minutos: number): Momento {
  return desdeMinutosAbsolutos(aMinutosAbsolutos(momento) - minutos);
}

/**
 * Recordatorios que corresponden a un turno (CP-S5-50 a 53): uno 24 horas
 * antes y otro 2 horas antes, salvo los que ya habían pasado al reservar.
 */
export function recordatoriosDelTurno(
  inicio: Momento,
  reservadoEn: Momento,
): { tipo: TipoRecordatorio; momento: Momento }[] {
  const reserva = aMinutosAbsolutos(reservadoEn);
  return (Object.keys(ANTICIPACION_MIN) as TipoRecordatorio[])
    .map((tipo) => ({
      tipo,
      momento: restarMinutos(inicio, ANTICIPACION_MIN[tipo]),
    }))
    .filter(({ momento }) => aMinutosAbsolutos(momento) > reserva);
}
