import { Plantilla } from '../entities/enums';

/** Paneles del núcleo común: los habilitan todas las plantillas (RF-23, RF-85). */
export const PANELES_NUCLEO = [
  'servicios',
  'agenda',
  'clientes',
  'finanzas',
  'empleados',
] as const;

const PANELES_DE_RUBRO: Record<Plantilla, readonly string[]> = {
  [Plantilla.GENERICO]: [],
  [Plantilla.ODONTOLOGIA]: ['tratamientos', 'presupuestos', 'historial-dental'],
  [Plantilla.NUTRICION]: ['objetivos', 'planes-alimentacion'],
};

/** Paneles que solo usa el dueño: nunca se asignan a un empleado (CU 13). */
const SOLO_DUENO = new Set(['empleados']);

/** Paneles que habilita una plantilla: el núcleo más los de su rubro (RF-23). */
export function panelesPorPlantilla(plantilla: Plantilla): string[] {
  return [...PANELES_NUCLEO, ...PANELES_DE_RUBRO[plantilla]];
}

/** Paneles que el dueño puede dar a sus empleados (RF-54, RF-55). */
export function panelesAsignables(plantilla: Plantilla): string[] {
  return panelesPorPlantilla(plantilla).filter(
    (panel) => !SOLO_DUENO.has(panel),
  );
}

/**
 * Paneles que ve un empleado: los individuales si los tiene (RF-55) o, si no,
 * los por defecto del negocio (RF-54); siempre dentro de los asignables y en
 * el orden de la plantilla.
 */
export function panelesDeEmpleado(
  plantilla: Plantilla,
  individuales: string[] | null,
  porDefecto: string[],
): string[] {
  const elegidos = new Set(individuales ?? porDefecto);
  return panelesAsignables(plantilla).filter((panel) => elegidos.has(panel));
}
