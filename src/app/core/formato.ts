const ARS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const ARS2 = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Siempre con centavos: $ 32.709.610,21. */
export const ars2 = (n: number | null | undefined) => (n == null ? '—' : ARS2.format(n));
export const ars = (n: number | null | undefined) => (n == null ? '—' : Number.isInteger(n) ? ARS.format(n) : ARS2.format(n));

/** «hace 3 h», «hace 2 días»… */
export function hace(iso: string | null | undefined, ahora = Date.now()): string {
  if (!iso) return 'Nunca';
  const min = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} día${d === 1 ? '' : 's'}`;
}
