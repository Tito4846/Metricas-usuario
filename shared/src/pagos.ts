import type { DatosPagosArca } from './models';

/** Lo que comparten la tarjeta «Pagos ARCA» de la ficha y la del mail. */

/** Desde cuántos períodos seguidos sin pagar el aviso pasa a rojo y el riesgo es alto. */
export const CONSECUTIVOS_GRAVES = 2;
/** La barra va de 0 a 10 períodos. */
export const ESCALA_PERIODOS = 10;

/** Si hay algo para mostrar: se leyó alguna vez, aunque el último intento haya fallado. */
export const hayPagos = (p: DatosPagosArca | null | undefined): p is DatosPagosArca => !!p?.actualizada_en;

/** De la cuota, cuánto capital hay que deber en un mes para que cuente como impago: deja afuera las diferencias chicas. */
const PARTE_DE_LA_CUOTA = 0.25;
/** Por debajo de esto, en pesos, es un redondeo de CCMA y no un período adeudado. */
const RESIDUO = 10;
/** CCMA junta lo de Autónomos con lo del Monotributo, pero no cuenta para la baja. */
const esAutonomos = (concepto: string) => /\(AUT\)$/.test(concepto);
const indice = (periodo: string) => Number(periodo.slice(-4)) * 12 + Number(periodo.slice(0, 2));

/**
 * Los períodos seguidos impagos que cuentan para la baja automática: los que llegan hasta el último
 * vencido y deben capital del Monotributo. No cuentan los intereses sueltos, ni Autónomos, ni las rachas viejas.
 */
export const periodosBaja = (p: DatosPagosArca): number => mesesBaja(p).length;

/** Cuáles son esos períodos, del más nuevo al más viejo. */
export function mesesBaja(p: DatosPagosArca): string[] {
  if (!p.composicion_deuda?.length) return [];
  const meses = new Map(mesesDeuda(p).map((m) => [indice(m.periodo), m]));
  const impago = (mes: number) => {
    const m = meses.get(mes);
    return !!m && !m.sin_vencer && cuotaDe(m) > Math.max(RESIDUO, PARTE_DE_LA_CUOTA * p.cuota_mensual);
  };
  const lectura = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(p.actualizada_en));
  const [anio, mes, dia] = lectura.split('-').map(Number);
  const actual = anio * 12 + mes;
  // Vence el 20 o el día hábil que sigue: hasta entonces, el último vencido es el mes anterior.
  let m = impago(actual) ? actual : dia <= 22 ? actual - 1 : 0;
  const racha: string[] = [];
  for (; impago(m); m--) racha.push(meses.get(m)!.periodo);
  return racha;
}

/** De qué se compone la cuota de este cliente. Vacío si lo que se sabe no da la cuota: no se supone. */
export function detalleCuota(p: DatosPagosArca): { concepto: string; importe: number }[] {
  const cierra = (d: { importe: number }[]) => d.length > 0 && Math.abs(d.reduce((a, x) => a + x.importe, 0) - p.cuota_mensual) < 1;
  if (p.cuota_detalle && cierra(p.cuota_detalle)) return p.cuota_detalle;
  // Una lectura vieja: sirve el último mes que se debe entero.
  const items = (p.composicion_deuda ?? []).filter((i) => !esAutonomos(i.concepto) && i.capital > 0);
  for (const periodo of new Set(items.map((i) => i.periodo))) {
    const d = items.filter((i) => i.periodo === periodo).map((i) => ({ concepto: i.concepto, importe: i.capital }));
    if (cierra(d)) return d;
  }
  return [];
}

/** Con `soloAnio` (la foto del mail) mira solo la deuda del año en curso, y lo dice. */
export function avisoPagos(p: DatosPagosArca, soloAnio = false, anioActual = new Date().getFullYear()): { texto: string; tono: 'ok' | 'ambar' | 'mal' } {
  const n = periodosBaja(p);
  if (n) return { texto: `${n} ${n === 1 ? 'período adeudado' : 'períodos adeudados consecutivos'}`, tono: n >= CONSECUTIVOS_GRAVES ? 'mal' : 'ambar' };
  const anios = deudaPorAnio(p).filter((a) => a.periodos);
  if (!anios.length) return { texto: 'Al día', tono: 'ok' };
  const delAnio = anios.filter((a) => a.anio >= anioActual);
  if (soloAnio && !delAnio.length) return { texto: `${anioActual} al día`, tono: 'ok' };
  // No debe ninguna cuota: lo que queda en CCMA son intereses o Autónomos.
  if (!(soloAnio ? delAnio : anios).some((a) => a.meses.some((m) => !m.sin_vencer && cuotaDe(m) >= RESIDUO))) return { texto: 'Cuotas al día · otros saldos', tono: 'ambar' };
  return { texto: delAnio.length ? 'Con saldo pendiente' : 'Deuda de años anteriores', tono: 'ambar' };
}

/** Siempre sale en el cuadro, aunque no se haya podido leer. */
export const textoDebito = (p: DatosPagosArca) => (p.debito_automatico === 'SI' ? 'SÍ' : p.debito_automatico === 'NO' ? 'NO' : 'Sin informar');

export interface MesDeuda {
  periodo: string;
  /** Impuesto Integrado (020). */
  capital: number;
  /** Jubilación (021), Obra Social (024) y, en el Monotributo Unificado, Ingresos Brutos. */
  capital_otros: number;
  intereses: number;
  /** Lo de Autónomos: su capital y, con los intereses, su total. */
  capital_autonomos: number;
  autonomos: number;
  total: number;
  /** CCMA ya lo incluye en el total, pero todavía no venció. */
  sin_vencer: boolean;
  /** Un saldo ínfimo: suma en el total, pero no cuenta como período adeudado. */
  residual: boolean;
}

/** Lo que se debe de la cuota del Monotributo, sin intereses. */
const cuotaDe = (m: MesDeuda) => m.capital + m.capital_otros;

/** La deuda junta por mes, del más nuevo al más viejo (así viene guardada). */
export function mesesDeuda(p: DatosPagosArca): MesDeuda[] {
  const meses = new Map<string, MesDeuda>();
  for (const i of p.composicion_deuda ?? []) {
    const m = meses.get(i.periodo) ?? { periodo: i.periodo, capital: 0, capital_otros: 0, intereses: 0, capital_autonomos: 0, autonomos: 0, total: 0, sin_vencer: false, residual: false };
    m[esAutonomos(i.concepto) ? 'capital_autonomos' : i.concepto.endsWith('(020)') ? 'capital' : 'capital_otros'] += i.capital;
    if (esAutonomos(i.concepto)) m.autonomos += i.total;
    m.intereses += i.intereses;
    m.total += i.total;
    meses.set(i.periodo, m);
  }
  const lista = [...meses.values()];
  // Lo que sobra respecto de los períodos adeudados son los meses más nuevos, sin vencer.
  const sinVencer = Math.max(0, lista.length - p.periodos_adeudados);
  return lista.map((m, i) => ({ ...m, sin_vencer: i < sinVencer, residual: i >= sinVencer && m.total < RESIDUO }));
}

/** De qué es la deuda de esos meses. Sumado da su total. */
export function tiposDeuda(meses: MesDeuda[]): { cuotas: number; autonomos: number; intereses: number; sin_vencer: number } {
  const suma = (f: (m: MesDeuda) => number) => meses.reduce((a, m) => a + f(m), 0);
  const cuotas = suma((m) => (m.sin_vencer ? 0 : cuotaDe(m)));
  const autonomos = suma((m) => (m.sin_vencer ? 0 : m.autonomos));
  const sin_vencer = suma((m) => (m.sin_vencer ? m.total : 0));
  return { cuotas, autonomos, intereses: suma((m) => m.total) - cuotas - autonomos - sin_vencer, sin_vencer };
}

/** Los meses vencidos que se deben, sin los saldos ínfimos. */
export const periodosAdeudados = (p: DatosPagosArca) => deudaPorAnio(p).reduce((a, x) => a + x.periodos, 0);

export interface AnioDeuda {
  anio: number;
  total: number;
  /** Meses vencidos que se deben, sin los saldos ínfimos. */
  periodos: number;
  /** Los que CCMA ya incluye en el total, pero todavía no vencieron. */
  sin_vencer: number;
  meses: MesDeuda[];
}

/** La deuda junta por año, del más nuevo al más viejo. */
export function deudaPorAnio(p: DatosPagosArca): AnioDeuda[] {
  const anios = new Map<number, AnioDeuda>();
  for (const m of mesesDeuda(p)) {
    const anio = Number(m.periodo.slice(-4));
    const a = anios.get(anio) ?? { anio, total: 0, periodos: 0, sin_vencer: 0, meses: [] };
    a.total += m.total;
    if (m.sin_vencer) a.sin_vencer++;
    else if (!m.residual) a.periodos++;
    a.meses.push(m);
    anios.set(anio, a);
  }
  return [...anios.values()];
}

/** «3 períodos», «3 períodos + 1 sin vencer» o «1 sin vencer». */
export const textoPeriodos = (a: Pick<AnioDeuda, 'periodos' | 'sin_vencer'>) =>
  [a.periodos || !a.sin_vencer ? `${a.periodos} ${a.periodos === 1 ? 'período' : 'períodos'}` : '', a.sin_vencer ? `${a.sin_vencer} sin vencer` : ''].filter(Boolean).join(' + ');

export interface RenglonDeuda {
  /** «2026 · 2 períodos» o «2023–2025 · 11 períodos». */
  detalle: string;
  total: number;
}

/** Lo pendiente del año en curso y, si hay, lo de los años anteriores. Sumados dan el total de CCMA. */
export function desgloseDeuda(p: DatosPagosArca, anioActual = new Date().getFullYear()): { actual: RenglonDeuda; anteriores: (RenglonDeuda & { conceptos: { nombre: string; total: number }[] }) | null } {
  const anios = deudaPorAnio(p);
  const renglon = (etiqueta: string, as: AnioDeuda[]): RenglonDeuda => {
    const suma = (f: (a: AnioDeuda) => number) => as.reduce((s, a) => s + f(a), 0);
    return { detalle: `${etiqueta} · ${textoPeriodos({ periodos: suma((a) => a.periodos), sin_vencer: suma((a) => a.sin_vencer) })}`, total: suma((a) => a.total) };
  };
  const viejos = anios.filter((a) => a.anio < anioActual);
  const [hasta, desde] = [viejos[0]?.anio, viejos.at(-1)?.anio];
  const t = tiposDeuda(viejos.flatMap((a) => a.meses));
  const conceptos = [{ nombre: 'Cuotas de Monotributo', total: t.cuotas }, { nombre: 'Intereses de Monotributo', total: t.intereses }, { nombre: 'Autónomos, con intereses', total: t.autonomos }].filter((c) => c.total >= 0.005);
  return {
    actual: renglon(String(anioActual), anios.filter((a) => a.anio >= anioActual)),
    anteriores: viejos.length ? { ...renglon(desde === hasta ? `${hasta}` : `${desde}–${hasta}`, viejos), conceptos } : null,
  };
}

/** Qué se debe de cada mes; Autónomos, solo si hay. */
export const partesDeuda = (m: MesDeuda) => [
  { nombre: 'Capital', debe: m.capital > 0 },
  { nombre: 'Capital otros', debe: m.capital_otros > 0 },
  ...(m.capital_autonomos > 0 ? [{ nombre: 'Autónomos', debe: true }] : []),
  { nombre: 'Intereses', debe: m.intereses > 0 },
];

/** Largo de la barra, en %. */
export const avancePagos = (p: DatosPagosArca) => Math.min(100, (periodosBaja(p) / ESCALA_PERIODOS) * 100);

/** «16 dic, 15:04», en hora argentina. */
export function fechaPagos(iso: string): string {
  const partes = new Intl.DateTimeFormat('es-AR', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires',
  }).formatToParts(new Date(iso));
  const v = (t: string) => partes.find((x) => x.type === t)?.value ?? '';
  return `${v('day')} ${v('month').replace('.', '')}, ${v('hour')}:${v('minute')}`;
}
