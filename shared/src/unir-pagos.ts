import type { DatosPagosArca } from './models';

/** Si la lectura nueva falló, se conserva lo último que se leyó bien, con el motivo. */
export function unirPagos(previo: DatosPagosArca | null | undefined, nuevo: DatosPagosArca | null | undefined): DatosPagosArca | null {
  if (!nuevo) return previo ?? null;
  if (nuevo.estado === 'ok' || !previo?.actualizada_en) return nuevo;
  return { ...previo, estado: nuevo.estado, mensaje_estado: nuevo.mensaje_estado };
}
