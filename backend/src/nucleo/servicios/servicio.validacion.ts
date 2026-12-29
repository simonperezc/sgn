import { TipoHorario } from '../entities/enums';
import {
  errorEnFranjas,
  normalizarFranjas,
  normalizarHorario,
  validarHorario,
  type ErrorCampo,
  type Franja,
  type HorarioDisponible,
} from '../negocios/negocio.validacion';
import { validarFecha } from '../turnos/turno.validacion';

const MAX_NOMBRE = 120;
const MAX_DURACION = 24 * 60;

export function validarNombreServicio(valor: unknown): ErrorCampo | null {
  if (typeof valor !== 'string' || valor.trim() === '') {
    return { campo: 'nombre', mensaje: 'Ingresá el nombre del servicio' };
  }
  if (valor.trim().length > MAX_NOMBRE) {
    return {
      campo: 'nombre',
      mensaje: `El nombre no puede superar los ${MAX_NOMBRE} caracteres`,
    };
  }
  return null;
}

/** Tope de numeric(12,2). */
const MAX_PRECIO = 9_999_999_999.99;

/**
 * Precio opcional en pesos uruguayos (vacío = sin precio). Hace falta para
 * cobrar en línea (CU 8, CP-S4-29). Mayor a 0 y con hasta 2 decimales.
 */
export function validarPrecio(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null || valor === '') {
    return null;
  }
  if (
    typeof valor !== 'number' ||
    !Number.isFinite(valor) ||
    valor <= 0 ||
    valor > MAX_PRECIO ||
    Math.round(valor * 100) !== Number((valor * 100).toFixed(6))
  ) {
    return {
      campo: 'precio',
      mensaje: 'El precio debe ser un número mayor a 0, con hasta 2 decimales',
    };
  }
  return null;
}

/** Precio validado como lo guarda la base, o nulo si no tiene. */
export function precioAGuardar(valor: unknown): string | null {
  return typeof valor === 'number' ? valor.toFixed(2) : null;
}

/** La duración son minutos enteros y positivos (CP-S3-21, CP-S3-22). */
export function validarDuracion(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null || valor === '') {
    return {
      campo: 'duracionMin',
      mensaje: 'Ingresá la duración del servicio',
    };
  }
  if (
    typeof valor !== 'number' ||
    !Number.isInteger(valor) ||
    valor <= 0 ||
    valor > MAX_DURACION
  ) {
    return {
      campo: 'duracionMin',
      mensaje: `La duración debe ser de 1 a ${MAX_DURACION} minutos`,
    };
  }
  return null;
}

const MAX_FECHAS = 100;

/**
 * Horario propio del servicio (RF-103): el del negocio, días y franjas propios
 * o solo fechas puntuales, desde `hoy` en adelante (CP-S6-70).
 */
export function validarHorarioServicio(
  tipo: unknown,
  horario: unknown,
  hoy: string,
): ErrorCampo | null {
  if (!Object.values(TipoHorario).includes(tipo as TipoHorario)) {
    return { campo: 'tipoHorario', mensaje: 'Elegí el horario del servicio' };
  }
  if ((tipo as TipoHorario) === TipoHorario.NEGOCIO) {
    return null;
  }
  if ((tipo as TipoHorario) === TipoHorario.SEMANAL) {
    return validarHorario(
      horario,
      'horario',
      'Definí al menos un día de atención del servicio',
    );
  }

  const error = (mensaje: string): ErrorCampo => ({
    campo: 'horario',
    mensaje,
  });
  const fechas =
    typeof horario === 'object' && horario !== null && !Array.isArray(horario)
      ? Object.entries(horario)
      : [];
  if (fechas.length === 0) {
    return error('Agregá al menos una fecha');
  }
  if (fechas.length > MAX_FECHAS) {
    return error(`Podés cargar hasta ${MAX_FECHAS} fechas`);
  }
  for (const [fecha, franjas] of fechas) {
    if (validarFecha(fecha)) {
      return error('Revisá las fechas del servicio');
    }
    const etiqueta = fecha.split('-').reverse().join('/');
    if (fecha < hoy) {
      return error(`La fecha ${etiqueta} ya pasó`);
    }
    if (Array.isArray(franjas) && franjas.length === 0) {
      return error(`Agregá al menos una franja el ${etiqueta}`);
    }
    const mensaje = errorEnFranjas(etiqueta, franjas);
    if (mensaje) {
      return error(mensaje);
    }
  }
  return null;
}

/** Horario ya validado, como se guarda. */
export function horarioServicioAGuardar(
  tipo: TipoHorario,
  horario: unknown,
): Record<string, Franja[]> | null {
  if (tipo === TipoHorario.NEGOCIO) {
    return null;
  }
  if (tipo === TipoHorario.SEMANAL) {
    return normalizarHorario(horario as HorarioDisponible);
  }
  return Object.fromEntries(
    Object.entries(horario as Record<string, Franja[]>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([fecha, franjas]) => [fecha, normalizarFranjas(franjas)]),
  );
}
