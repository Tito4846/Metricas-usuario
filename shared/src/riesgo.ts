import type { MetricasCliente, NivelRiesgo } from './models';
import { CONSECUTIVOS_GRAVES, hayPagos, periodosBaja } from './pagos';

/** Desde qué avance dentro de su categoría (en %) el riesgo es medio: a mitad de camino de subir. */
export const AVANCE_MEDIO = 50;

/** Meses seguidos sin pagar que cuentan para la baja, según la última lectura buena de CCMA. null: nunca se leyó. */
export const consecutivos = (m: MetricasCliente | null): number | null => (hayPagos(m?.pagos_arca) ? periodosBaja(m!.pagos_arca!) : null);

/** Cuánto avanzó (en %) del tope de la categoría anterior al de la suya. null: está en otra escala o no se sabe. */
export const avanceCategoria = (m: MetricasCliente | null): number | null => (m?.escala && m.escala.letra === m.categoria ? m.escala.avance : null);

/**
 * El riesgo del cliente:
 * - alto: debe CONSECUTIVOS_GRAVES o más períodos seguidos, o está por subir de categoría (o ya la excedió);
 * - medio: va por la mitad de su categoría o más, o proyecta subir;
 * - bajo: ninguna de las dos. Las deudas salteadas no cuentan.
 */
export function nivelTotal(m: MetricasCliente | null): NivelRiesgo {
  if ((consecutivos(m) ?? 0) >= CONSECUTIVOS_GRAVES) return 'alto';
  if (!m || m.nivel_riesgo === 'sin_datos') return 'sin_datos';
  const subir = m.recategorizacion?.riesgo;
  if (m.nivel_riesgo === 'alto' || subir === 'alto') return 'alto';
  return subir === 'medio' || (avanceCategoria(m) ?? 0) >= AVANCE_MEDIO ? 'medio' : 'bajo';
}
