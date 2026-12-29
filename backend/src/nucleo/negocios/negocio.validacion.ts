import { Plantilla } from '../entities/enums';

export const DIAS_SEMANA = [
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
] as const;

export type DiaSemana = (typeof DIAS_SEMANA)[number];

/** Rango de atención en formato HH:MM. */
export interface Franja {
  inicio: string;
  fin: string;
}

/** Horario por día, con una o más franjas (por ejemplo, corte al mediodía). */
export type HorarioDisponible = Partial<Record<DiaSemana, Franja[]>>;

export interface ErrorCampo {
  campo: string;
  mensaje: string;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_NOMBRE = 120;
const MAX_CONTACTO = 120;
const MAX_DIRECCION = 200;

/** Un nombre compuesto solo por espacios cuenta como vacío (CP-S3-06). */
export function validarNombre(valor: unknown): ErrorCampo | null {
  if (typeof valor !== 'string' || valor.trim() === '') {
    return { campo: 'nombre', mensaje: 'Ingresá el nombre del negocio' };
  }
  if (valor.trim().length > MAX_NOMBRE) {
    return {
      campo: 'nombre',
      mensaje: `El nombre no puede superar los ${MAX_NOMBRE} caracteres`,
    };
  }
  return null;
}

/** Franjas de un día o de una fecha; devuelve el mensaje de error o nulo. */
export function errorEnFranjas(etiqueta: string, franjas: unknown) {
  if (!Array.isArray(franjas)) {
    return `El horario del ${etiqueta} no es válido`;
  }
  const validas: Franja[] = [];
  for (const franja of franjas as unknown[]) {
    const { inicio, fin } = (franja ?? {}) as Record<string, unknown>;
    if (
      typeof inicio !== 'string' ||
      typeof fin !== 'string' ||
      !HORA.test(inicio) ||
      !HORA.test(fin)
    ) {
      return `Revisá las horas del ${etiqueta}: usá el formato HH:MM`;
    }
    if (fin <= inicio) {
      return `La hora de fin debe ser posterior a la de inicio (${etiqueta})`;
    }
    validas.push({ inicio, fin });
  }
  validas.sort((a, b) => a.inicio.localeCompare(b.inicio));
  return validas.some((f, i) => i > 0 && f.inicio < validas[i - 1].fin)
    ? `Las franjas del ${etiqueta} se superponen`
    : null;
}

/** Franjas ordenadas por hora de inicio, sin otros campos. */
export function normalizarFranjas(franjas: Franja[]): Franja[] {
  return [...franjas]
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
    .map(({ inicio, fin }) => ({ inicio, fin }));
}

/**
 * El horario es obligatorio (RF-17). Cada franja debe terminar después de
 * empezar (CP-S3-07) y las franjas de un mismo día no pueden superponerse.
 */
export function validarHorario(
  valor: unknown,
  campo = 'horarioDisponible',
  siFalta = 'Definí el horario disponible del negocio',
): ErrorCampo | null {
  const error = (mensaje: string): ErrorCampo => ({ campo, mensaje });
  const faltante = error(siFalta);

  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    return faltante;
  }

  let hayFranjas = false;
  for (const [dia, franjas] of Object.entries(valor)) {
    if (!(DIAS_SEMANA as readonly string[]).includes(dia)) {
      return error(`El día "${dia}" no es válido`);
    }
    const mensaje = errorEnFranjas(dia, franjas);
    if (mensaje) {
      return error(mensaje);
    }
    hayFranjas ||= (franjas as unknown[]).length > 0;
  }

  return hayFranjas ? null : faltante;
}

export function validarPlantilla(valor: unknown): ErrorCampo | null {
  if (!Object.values(Plantilla).includes(valor as Plantilla)) {
    return {
      campo: 'plantilla',
      mensaje: 'Elegí una plantilla para el negocio',
    };
  }
  return null;
}

/** Contacto y dirección son opcionales; si vienen, deben ser texto acotado. */
export function validarTextoOpcional(
  campo: 'contacto' | 'direccion',
  valor: unknown,
): ErrorCampo | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  const maximo = campo === 'contacto' ? MAX_CONTACTO : MAX_DIRECCION;
  if (typeof valor !== 'string' || valor.length > maximo) {
    return {
      campo,
      mensaje: `El campo no puede superar los ${maximo} caracteres`,
    };
  }
  return null;
}

/** Deja solo los días con franjas, ordenadas por hora de inicio. */
export function normalizarHorario(valor: HorarioDisponible): HorarioDisponible {
  const resultado: HorarioDisponible = {};
  for (const dia of DIAS_SEMANA) {
    const franjas = valor[dia];
    if (franjas?.length) {
      resultado[dia] = normalizarFranjas(franjas);
    }
  }
  return resultado;
}
