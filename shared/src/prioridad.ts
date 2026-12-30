import type { CategoriaArca, MetricasCliente } from './models';
import { conclusiones, PESO_TEMA, type Conclusion } from './conclusiones';

/**
 * A quién mirar primero. No es un puntaje: cada nivel sale de motivos concretos, que se muestran.
 * - urgente: superó el máximo del régimen o el límite de compras, debe cuotas seguidas, o tiene que
 *   subir de categoría y el cierre es en menos de un mes (o ya se está presentando);
 * - pronto: hay algo para resolver, pero todavía hay tiempo;
 * - seguir: nada que hacer hoy, pero se ve venir algo;
 * - al_dia: nada;
 * - sin_datos: nunca se leyó, o la lectura es vieja y no muestra nada importante.
 */
export type Prioridad = 'urgente' | 'pronto' | 'seguir' | 'al_dia' | 'sin_datos';

export const NOMBRE_PRIORIDAD: Record<Prioridad, string> = { urgente: 'Urgente', pronto: 'Resolver pronto', seguir: 'Para seguir', al_dia: 'Al día', sin_datos: 'Sin datos' };
export const PRIORIDADES = Object.keys(NOMBRE_PRIORIDAD) as Prioridad[];

/** Con el cierre a menos de estos días, subir de categoría es urgente. */
const DIAS_URGENTE = 30;

export interface PrioridadCliente {
  nivel: Prioridad;
  /** Del más importante al menos; vacío si está al día. */
  motivos: Conclusion[];
}

export function prioridadDe(m: MetricasCliente | null | undefined, hoy = new Date(), tabla: CategoriaArca[] = [], actividad?: string): PrioridadCliente {
  if (!m) return { nivel: 'sin_datos', motivos: [] };
  const motivos = conclusiones(m, hoy, tabla, actividad).filter((c) => c.tono !== 'ok');
  const deLectura = motivos.some((c) => c.tema === 'lectura');
  const utiles = motivos.filter((c) => c.tema !== 'lectura');
  const presentando = hoy.getMonth() % 6 === 0;
  const urgente = utiles.some((c) => c.tono === 'mal' && (c.tema !== 'sube' || presentando || m.recategorizacion.dias_restantes <= DIAS_URGENTE));
  const nivel: Prioridad = urgente ? 'urgente'
    : utiles.some((c) => c.tono === 'mal' || c.tono === 'ambar') ? 'pronto'
    : deLectura || m.facturado_12m == null || m.estado_delegacion === 'sin_delegacion' ? 'sin_datos'
    : utiles.length ? 'seguir' : 'al_dia';
  return { nivel, motivos };
}

const primero = (p: PrioridadCliente) => (p.motivos[0] ? PESO_TEMA[p.motivos[0].tema] : 99);

/** De lo más urgente a lo menos: por nivel, por el motivo principal, por cuántos tiene y por cuánto usó del tope. */
export function compararPrioridad(a: { prioridad: PrioridadCliente; m: MetricasCliente | null }, b: { prioridad: PrioridadCliente; m: MetricasCliente | null }): number {
  return PRIORIDADES.indexOf(a.prioridad.nivel) - PRIORIDADES.indexOf(b.prioridad.nivel) || primero(a.prioridad) - primero(b.prioridad)
    || b.prioridad.motivos.length - a.prioridad.motivos.length || (b.m?.porcentaje_tope ?? 0) - (a.m?.porcentaje_tope ?? 0);
}
