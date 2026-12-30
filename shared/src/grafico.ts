import type { MesFacturado } from './models';

/** Lo que comparten el gráfico de la ficha y el del mail, para que se vean igual. */

export const COLORES_GRAFICO = { emitida: '#3d9dc3', personal: '#ffb6b0', actividad: '#ff7062' };

/** Alto de cada parte, sin negativos (un mes con más notas de crédito que facturas va en cero). */
export function partesDelMes(m: MesFacturado): { emitida: number; personal: number; actividad: number } {
  const gastos = Math.max(0, m.gastos);
  const actividad = Math.min(gastos, Math.max(0, m.gastos_actividad ?? 0));
  return { emitida: Math.max(0, m.ingresos), personal: gastos - actividad, actividad };
}

/** Escala «linda» para el eje: 0, 2.000.000, 4.000.000… */
export function escalaEje(max: number): { tope: number; paso: number } {
  if (max <= 0) return { tope: 1_000_000, paso: 200_000 };
  const bruto = max / 6;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p >= bruto)!;
  return { tope: Math.ceil(max / paso) * paso, paso };
}

/** «Ene 26», «Feb», «Mar»… «Dic 26»: el año va en el primero, en el último y donde cambia. */
export const etiquetasMeses = (meses: MesFacturado[]): string[] =>
  meses.map((m, i) => (i === 0 || i === meses.length - 1 || m.mes.endsWith('-01') ? m.etiqueta : m.etiqueta.slice(0, 3)));

/** «1° sem. 26», o «1° sem. 25/26» si los 12 meses toman partes de dos años. */
export function nombreSemestre(n: 1 | 2, meses: MesFacturado[]): string {
  const anios = [...new Set(meses.filter((m) => Number(m.mes.slice(5)) < 7 === (n === 1)).map((m) => m.mes.slice(2, 4)))];
  return `${n}° sem. ${anios.join('/')}`.trim();
}
