import type { MetricasCliente } from '@shared/models';

/** «E», o «Excede K». */
export const nombreSugerida = (c: string | null | undefined) => (c === 'EXCEDE_K' ? 'Excede K' : (c ?? '—'));

/** Por qué no hay datos. */
export function sinDatos(m: MetricasCliente | null, tieneCategoria: boolean): string {
  if (!m || m.estado_delegacion === 'pendiente') return 'Sin lectura de Mis Comprobantes';
  if (!m.ultima_actualizacion) return 'No se pudo leer Mis Comprobantes';
  return tieneCategoria ? 'La última lectura tiene más de 30 días' : 'Falta la categoría: se lee de ARCA al actualizar';
}
