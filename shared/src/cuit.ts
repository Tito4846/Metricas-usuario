/** 20333333334 → 20-33333333-4 (solo para mostrar; se guarda sin guiones). */
export function formatearCuit(cuit: string): string {
  const d = (cuit ?? '').replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : cuit;
}

export function limpiarCuit(cuit: string): string {
  return (cuit ?? '').replace(/\D/g, '');
}

/** Dígito verificador (Módulo 11) de los primeros 10 dígitos de una CUIT; null si esa combinación no existe. */
export function digitoCuit(diez: string): number | null {
  if (!/^\d{10}$/.test(diez)) return null;
  const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((s, peso, i) => s + peso * Number(diez[i]), 0);
  const dv = (11 - (suma % 11)) % 11;
  return dv === 10 ? null : dv;
}

export const cuitValida = (cuit: string): boolean => /^\d{11}$/.test(cuit) && digitoCuit(cuit.slice(0, 10)) === Number(cuit[10]);

/**
 * Las CUIT/CUIL que puede tener un DNI. La 20 y la 27 son las habituales; cuando a una
 * no le da el dígito verificador, a esa persona le toca la 23.
 */
export function cuitsPosibles(dni: string): string[] {
  const d = dni.padStart(8, '0');
  const armar = (prefijo: string) => {
    const dv = digitoCuit(prefijo + d);
    return dv === null ? null : prefijo + d + dv;
  };
  return [...new Set(['20', '27'].map((p) => armar(p) ?? armar('23')).filter((c) => c !== null))];
}
