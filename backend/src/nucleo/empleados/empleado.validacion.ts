import type { ErrorCampo } from '../negocios/negocio.validacion';

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_CORREO = 254;

/** El correo se compara sin espacios ni mayúsculas (CP-S5-04). */
export function normalizarCorreo(valor: string): string {
  return valor.trim().toLowerCase();
}

/** CP-S5-03: un texto que no es un correo se rechaza con un mensaje claro. */
export function validarCorreo(valor: unknown): ErrorCampo | null {
  if (
    typeof valor !== 'string' ||
    valor.trim().length > MAX_CORREO ||
    !CORREO.test(valor.trim())
  ) {
    return {
      campo: 'correo',
      mensaje:
        'Ingresá un correo electrónico válido, por ejemplo ana@correo.com',
    };
  }
  return null;
}

/**
 * Lista de paneles para un empleado o para los permisos por defecto: solo
 * paneles que el negocio puede asignar (RF-54, RF-55). Los repetidos se
 * ignoran. Una lista vacía es válida: el empleado no ve ningún panel.
 */
export function validarPaneles(
  valor: unknown,
  asignables: string[],
): ErrorCampo | null {
  if (
    !Array.isArray(valor) ||
    !valor.every(
      (panel): panel is string =>
        typeof panel === 'string' && asignables.includes(panel),
    )
  ) {
    return {
      campo: 'paneles',
      mensaje: `Elegí paneles entre: ${asignables.join(', ')}`,
    };
  }
  return null;
}
