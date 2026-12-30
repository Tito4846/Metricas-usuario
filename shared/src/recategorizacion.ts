import type { CategoriaArca, EstadoRecategorizacion, MetricasCliente, Seguimiento } from './models';

/**
 * La recategorización de cada semestre: qué cierre se está trabajando, cuánto suma cada
 * cliente en esos 12 meses y en qué quedó. Se hace en enero (cierre 31/12) y en julio (30/06).
 */

export interface PeriodoRecategorizacion {
  /** AAAA-MM-DD: el 30/06 o el 31/12. */
  cierre: string;
  /** «enero de 2027»: cuándo se presenta. */
  mes: string;
  /** El semestre ya cerró y se está presentando. */
  abierto: boolean;
}

/** ARCA suele dar los primeros días del mes siguiente: hasta ahí se sigue mostrando el cierre anterior. */
const DIAS_DE_GRACIA = 10;

export function periodoRecategorizacion(hoy = new Date()): PeriodoRecategorizacion {
  const [anio, mes] = [hoy.getFullYear(), hoy.getMonth()];
  const abierto = mes % 6 === 0 || (mes % 6 === 1 && hoy.getDate() <= DIAS_DE_GRACIA);
  const primero = mes < 6;
  // Abierto: el semestre anterior. Si no, el que está corriendo.
  const enero = abierto === primero;
  const deEnero = primero ? anio : anio + 1;
  return enero ? { cierre: `${deEnero - 1}-12-31`, mes: `enero de ${deEnero}`, abierto } : { cierre: `${anio}-06-30`, mes: `julio de ${anio}`, abierto };
}

export const diaCierre = (cierre: string) => cierre.split('-').reverse().slice(0, 2).join('/');
const indice = (mes: string) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7));
const diaArgentino = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(iso));

/** Lo facturado en los 12 meses que cerraron ese día. `definitivo`: se leyó con el semestre ya cerrado y no falta ningún mes. null sin lectura. */
export function totalAlCierre(m: MetricasCliente, cierre: string): { total: number; definitivo: boolean } | null {
  if (!m.series || m.facturado_12m == null) return null;
  if (m.facturado_cierre?.cierre === cierre) return { total: m.facturado_cierre.total, definitivo: true };
  const fin = indice(cierre);
  const meses = m.series.mensual.filter((x) => indice(x.mes) > fin - 12 && indice(x.mes) <= fin);
  const total = Math.round(meses.reduce((a, x) => a + x.ingresos, 0) * 100) / 100;
  return { total, definitivo: meses.length === 12 && !!m.ultima_actualizacion && diaArgentino(m.ultima_actualizacion) > cierre };
}

export const letraPara = (total: number, tabla: Pick<CategoriaArca, 'letra' | 'ingresosBrutos'>[]): string =>
  [...tabla].sort((a, b) => a.letra.localeCompare(b.letra)).find((c) => c.ingresosBrutos >= total)?.letra ?? 'EXCEDE_K';

export type TipoRecategorizacion = 'excluido' | 'sube' | 'baja' | 'igual' | 'sin_datos';

export interface FilaRecategorizacion {
  tipo: TipoRecategorizacion;
  /** Lo que suma al cierre; antes del cierre, lo que sumaría si sigue a este ritmo. */
  total: number | null;
  letra: string | null;
  /** false: es una estimación, o falta volver a leerlo después del cierre. */
  definitivo: boolean;
}

export function filaRecategorizacion(m: MetricasCliente | null, tabla: Pick<CategoriaArca, 'letra' | 'ingresosBrutos'>[], p: PeriodoRecategorizacion): FilaRecategorizacion {
  const nada: FilaRecategorizacion = { tipo: 'sin_datos', total: null, letra: null, definitivo: false };
  if (!m || !tabla.length) return nada;
  const cerrado = totalAlCierre(m, p.cierre);
  if (!cerrado) return nada;
  const total = p.abierto ? cerrado.total : (m.recategorizacion.facturacion_proyectada ?? cerrado.total);
  const letra = letraPara(total, tabla);
  const definitivo = p.abierto && cerrado.definitivo;
  if (letra === 'EXCEDE_K') return { tipo: 'excluido', total, letra, definitivo };
  if (!m.categoria) return { tipo: 'sin_datos', total, letra, definitivo };
  return { tipo: letra > m.categoria ? 'sube' : letra < m.categoria ? 'baja' : 'igual', total, letra, definitivo };
}

/** Lo que marcó el estudio para ese cierre. Al que queda igual con datos definitivos no hay que hacerle nada. */
export function estadoRecategorizacion(s: Seguimiento, cierre: string, f: Pick<FilaRecategorizacion, 'tipo' | 'definitivo'>): { estado: EstadoRecategorizacion | null; solo: boolean } {
  const puesto = s.recategorizaciones?.[cierre]?.estado;
  if (puesto) return { estado: puesto, solo: false };
  return f.tipo === 'igual' && f.definitivo ? { estado: 'no_hace_falta', solo: true } : { estado: null, solo: false };
}
