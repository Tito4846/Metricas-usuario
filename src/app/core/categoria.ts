import { Pipe, PipeTransform } from '@angular/core';
import type { Cliente } from '@shared/models';

/** Un color por categoría, con contraste de sobra para texto blanco encima. Siempre va con la letra al lado. */
const COLORES: Record<string, string> = {
  A: '#0f766e', B: '#1d4ed8', C: '#7c3aed', D: '#be185d', E: '#c2410c', F: '#4d7c0f', G: '#0369a1', H: '#a21caf', I: '#854d0e', J: '#4338ca', K: '#334155',
};
export const colorCategoria = (letra: string | null | undefined): string => COLORES[letra ?? ''] ?? '#64748b';

/** Junta por categoría, de la A a la K, sin cambiar el orden adentro de cada una. Los que no tienen van al final, con letra «». */
export function agruparPorCategoria<T extends { cliente: Pick<Cliente, 'categoria'> }>(lista: T[]): { letra: string; items: T[] }[] {
  const grupos = new Map<string, T[]>();
  for (const t of lista) {
    const letra = t.cliente.categoria ?? '';
    grupos.set(letra, [...(grupos.get(letra) ?? []), t]);
  }
  return [...grupos].map(([letra, items]) => ({ letra, items })).sort((a, b) => (a.letra || 'ZZ').localeCompare(b.letra || 'ZZ'));
}

/** «Servicios» → «Serv.», venta de bienes → «Bienes». */
export function abreviarActividad(actividad: string | undefined): string {
  const a = (actividad ?? '').trim();
  if (!a) return '';
  if (/servic/i.test(a)) return 'Serv.';
  if (/bien|venta|comerc/i.test(a)) return 'Bienes';
  return a;
}

/** Etiqueta de la categoría del cliente: «Cat. E · Serv.» (vacía si no la tiene). */
export function textoCategoria(c: Pick<Cliente, 'categoria' | 'actividad'>): string {
  if (!c.categoria) return '';
  const act = abreviarActividad(c.actividad);
  return `Cat. ${c.categoria}${act ? ' · ' + act : ''}`;
}

@Pipe({ name: 'categoria' })
export class CategoriaPipe implements PipeTransform {
  transform(c: Pick<Cliente, 'categoria' | 'actividad'>): string {
    return textoCategoria(c);
  }
}
