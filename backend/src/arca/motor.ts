import { leerComprobantes } from './comprobantes';
import type { Comprobante } from './fiscal';

/**
 * Motor de cálculo del Monotributo: de los CSV de Mis Comprobantes a los tres
 * cuadros. Está partido en dos pasos, `acumular` y `evaluarSituacion`, para poder
 * recalcular con la categoría y los topes de hoy sin volver a leer ARCA.
 */

export interface CategoriaArca {
  tope_ingresos: number;
}

export interface ResumenMensual {
  /** «2026-07». */
  mes: string;
  /** «Jul 26». */
  etiqueta: string;
  ingresos: number;
  gastos: number;
  /** Parte de los gastos. */
  gastos_actividad: number;
}

interface Totales {
  ingresos: number;
  gastos: number;
}

export interface Grafico {
  resumen_periodos: { semestre_1: Totales; semestre_2: Totales; anual: Totales };
  /** Los 12 meses calendario, con el mes en curso. */
  serie_mensual: ResumenMensual[];
}

export interface Acumulado {
  /** Los 12 meses calendario, con el mes en curso: contra esto se mide la categoría. */
  facturado_12m: number;
  /** Lo devengado de hoy − 365 días a hoy: solo para el margen hasta el tope de la K. */
  facturado_365d: number;
  /** Cada comprobante, entero en el mes en que se emitió. */
  grafico_por_fecha: Grafico;
  /** Cada comprobante, en partes iguales entre los meses de su período. */
  grafico_devengada: Grafico;
}

export interface Situacion {
  // Facturación acumulada
  tope_categoria_actual: number;
  porcentaje_tope: number;
  estado_tope: 'En parámetro' | 'Excede la categoría' | 'Sin categoría';
  categoria_sugerida: string;
  /** La que sigue a la sugerida. */
  siguiente_categoria: string | null;
  /** Hasta el tope de la categoría sugerida: pasarlo es subir a la siguiente. */
  margen_hasta_siguiente: number;
  /** Positivo = disponible; negativo = excedido. */
  diferencia_categoria_actual: number;
  margen_exclusion_365d: number;
  // Próxima recategorización
  cierre_semestre: string;
  dias_restantes: number;
  promedio_mensual: number;
  facturacion_proyectada_cierre: number;
  categoria_proyectada: string;
  nivel_riesgo: 'alto' | 'medio' | 'bajo';
}

export type ResultadoCalculoMonotributo = Acumulado & Situacion;

export const ORDEN_CATEGORIAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
/** A, B, C, E, M y las de MiPyME A, B y C: restan. Todo lo demás suma. */
export const CODIGOS_NOTA_CREDITO = new Set([3, 8, 13, 21, 53, 203, 208, 213]);
/**
 * Comprobantes A y M recibidos: los recibe el cliente como monotributista, por su actividad. Los demás se
 * cuentan como personales. Es una aproximación: ARCA no informa para qué fue cada compra.
 */
const CODIGOS_ACTIVIDAD = new Set([1, 2, 3, 4, 5, 51, 52, 53, 54, 201, 202, 203]);
const NOMBRES_MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const DIA = 86_400_000;
const dosDecimales = (n: number) => Number(n.toFixed(2));
export const claveMes = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** Los 12 meses calendario que terminan en el actual (en diciembre: de enero a hoy). */
export function periodo12m(hoy = new Date()): { desde: Date; hasta: Date } {
  return { desde: new Date(hoy.getFullYear(), hoy.getMonth() - 11, 1), hasta: new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) };
}

/** Los 12 meses que cerraron con el último semestre terminado: en enero, de enero a diciembre del año anterior. */
export function periodoCerrado(hoy = new Date()): { desde: Date; hasta: Date } {
  const mes = hoy.getMonth() < 6 ? 0 : 6;
  return { desde: new Date(hoy.getFullYear() - 1, mes, 1), hasta: new Date(hoy.getFullYear(), mes, 0) };
}

/** Hoy − 365 días … hoy. Siempre incluye los 12 meses calendario. */
export function periodo365d(hoy = new Date()): { desde: Date; hasta: Date } {
  const hasta = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return { desde: new Date(hasta.getFullYear(), hasta.getMonth(), hasta.getDate() - 365), hasta };
}

/**
 * Lo que se baja de ARCA: 14 meses, para no perder lo emitido antes cuyo período llega a la ventana.
 * Van en dos consultas porque Mis Comprobantes admite hasta un año en cada una; primero la más nueva.
 */
export function periodosDescarga(hoy = new Date()): { desde: Date; hasta: Date }[] {
  const ultimo = periodo365d(hoy);
  const d = ultimo.desde;
  // El 31 de diciembre menos 14 meses es el 31 de octubre; si el mes es más corto, su último día.
  const dia = Math.min(hoy.getDate(), new Date(hoy.getFullYear(), hoy.getMonth() - 13, 0).getDate());
  return [ultimo, { desde: new Date(hoy.getFullYear(), hoy.getMonth() - 14, dia), hasta: new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1) }];
}

const netoDe = (c: Comprobante) => (CODIGOS_NOTA_CREDITO.has(c.tipo) ? -1 : 1) * c.total * c.tipoCambio;

function porMes(comprobantes: Comprobante[], { desde, hasta }: { desde: Date; hasta: Date }): Map<string, number> {
  const meses = new Map<string, number>();
  for (const c of comprobantes) {
    if (c.fecha < desde || c.fecha.getTime() >= hasta.getTime() + DIA) continue;
    meses.set(claveMes(c.fecha), (meses.get(claveMes(c.fecha)) || 0) + netoDe(c));
  }
  return meses;
}

/** Reparte cada comprobante entre los meses de su período; sin período, va entero al de emisión. */
function porMesDevengado(comprobantes: Comprobante[], ventana: { desde: Date; hasta: Date }): Map<string, number> {
  const nMes = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const meses = porMes(comprobantes.filter((c) => !c.periodo), ventana);
  for (const c of comprobantes) {
    if (!c.periodo || c.fecha.getTime() >= ventana.hasta.getTime() + DIA) continue;
    const [desde, hasta] = [nMes(c.periodo.desde), nMes(c.periodo.hasta)];
    const cuota = netoDe(c) / (hasta - desde + 1);
    // Solo se anotan los meses que se muestran.
    for (let n = Math.max(desde, nMes(ventana.desde)); n <= Math.min(hasta, nMes(ventana.hasta)); n++) {
      const mes = claveMes(new Date(Math.floor(n / 12), n % 12, 1));
      meses.set(mes, (meses.get(mes) || 0) + cuota);
    }
  }
  return meses;
}

/**
 * Lo devengado entre dos días: partes iguales por mes del período y, en un mes cortado por la ventana,
 * los días que quedan adentro. Sin período, cuenta entero si se emitió en la ventana.
 */
function devengadoEntre(comprobantes: Comprobante[], ventana: { desde: Date; hasta: Date }): number {
  const dias = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / DIA) + 1);
  const mayor = (a: Date, b: Date) => (a > b ? a : b);
  const menor = (a: Date, b: Date) => (a < b ? a : b);
  let total = 0;
  for (const c of comprobantes) {
    if (c.fecha.getTime() >= ventana.hasta.getTime() + DIA) continue;
    if (!c.periodo) {
      if (c.fecha >= ventana.desde) total += netoDe(c);
      continue;
    }
    const { desde, hasta } = c.periodo;
    const meses = (hasta.getFullYear() - desde.getFullYear()) * 12 + hasta.getMonth() - desde.getMonth() + 1;
    for (let i = 0; i < meses; i++) {
      const a = mayor(desde, new Date(desde.getFullYear(), desde.getMonth() + i, 1));
      const b = menor(hasta, new Date(desde.getFullYear(), desde.getMonth() + i + 1, 0));
      total += (netoDe(c) / meses) * (dias(mayor(a, ventana.desde), menor(b, ventana.hasta)) / dias(a, b));
    }
  }
  return total;
}

function graficar(emitidos: Comprobante[], recibidos: Comprobante[], periodo: { desde: Date; hasta: Date }, sumar: typeof porMes): Grafico {
  const ingresosPorMes = sumar(emitidos, periodo);
  const gastosPorMes = sumar(recibidos, periodo);
  const actividadPorMes = sumar(recibidos.filter((c) => CODIGOS_ACTIVIDAD.has(c.tipo)), periodo);

  const serie: ResumenMensual[] = [];
  const [sem1, sem2, anual] = [0, 1, 2].map((): Totales => ({ ingresos: 0, gastos: 0 }));
  for (let d = new Date(periodo.desde.getFullYear(), periodo.desde.getMonth(), 1); d <= periodo.hasta; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const mes = claveMes(d);
    const ingresos = dosDecimales(ingresosPorMes.get(mes) || 0);
    const gastos = dosDecimales(gastosPorMes.get(mes) || 0);
    for (const t of [anual, d.getMonth() < 6 ? sem1 : sem2]) {
      t.ingresos += ingresos;
      t.gastos += gastos;
    }
    serie.push({ mes, etiqueta: `${NOMBRES_MESES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, ingresos, gastos, gastos_actividad: dosDecimales(actividadPorMes.get(mes) || 0) });
  }
  const redondeado = (t: Totales): Totales => ({ ingresos: dosDecimales(t.ingresos), gastos: dosDecimales(t.gastos) });
  return { resumen_periodos: { semestre_1: redondeado(sem1), semestre_2: redondeado(sem2), anual: redondeado(anual) }, serie_mensual: serie };
}

export function acumular(emitidos: Comprobante[], recibidos: Comprobante[], fechaReferencia = new Date()): Acumulado {
  const periodo = periodo12m(fechaReferencia);
  const porFecha = graficar(emitidos, recibidos, periodo, porMes);
  return {
    facturado_12m: porFecha.resumen_periodos.anual.ingresos,
    facturado_365d: dosDecimales(devengadoEntre(emitidos, periodo365d(fechaReferencia))),
    grafico_por_fecha: porFecha,
    grafico_devengada: graficar(emitidos, recibidos, periodo, porMesDevengado),
  };
}

const alcanza = (monto: number, categoriasArca: Record<string, CategoriaArca>) =>
  ORDEN_CATEGORIAS.find((c) => (categoriasArca[c]?.tope_ingresos ?? 0) >= monto) || 'EXCEDE_K';

/** Cuándo cierra el semestre en curso y cuántos días faltan: se cuentan días de calendario, sin la hora. */
export function cierreSemestre(fechaReferencia = new Date()) {
  const anio = fechaReferencia.getFullYear();
  const primero = fechaReferencia.getMonth() < 6;
  const fechaCierre = primero ? new Date(anio, 5, 30) : new Date(anio, 11, 31);
  const dias = Math.round((fechaCierre.getTime() - new Date(anio, fechaReferencia.getMonth(), fechaReferencia.getDate()).getTime()) / DIA);
  return { cierre_semestre: primero ? `30/06/${anio}` : `31/12/${anio}`, dias_restantes: dias };
}

export function evaluarSituacion(
  facturado12m: number,
  serieMensual: { ingresos: number }[],
  categoriaActual: string,
  categoriasArca: Record<string, CategoriaArca>,
  fechaReferencia = new Date(),
  facturado365d = facturado12m,
): Situacion {
  const cat = categoriaActual.toUpperCase();
  const topeActual = categoriasArca[cat]?.tope_ingresos ?? 0;
  const topeK = categoriasArca['K']?.tope_ingresos ?? 0;
  const categoriaSugerida = alcanza(facturado12m, categoriasArca);

  const idxSugerida = ORDEN_CATEGORIAS.indexOf(categoriaSugerida);
  const siguiente = idxSugerida >= 0 ? (ORDEN_CATEGORIAS[idxSugerida + 1] ?? null) : null;
  const topeSugerida = categoriasArca[categoriaSugerida]?.tope_ingresos ?? topeK;
  const porcentajeTope = topeActual > 0 ? dosDecimales((facturado12m / topeActual) * 100) : 0;

  const cierre = cierreSemestre(fechaReferencia);
  const promedioMensual = dosDecimales(facturado12m / 12);
  const mesesRestantes = cierre.dias_restantes / 30;
  // Al cierre, los meses más viejos ya salieron de la ventana y entran otros al ritmo del promedio.
  const antiguoASalir = serieMensual.slice(0, Math.round(mesesRestantes)).reduce((acc, m) => acc + m.ingresos, 0);
  const proyectada = dosDecimales(Math.max(facturado12m, facturado12m - antiguoASalir + promedioMensual * mesesRestantes));
  const categoriaProyectada = alcanza(proyectada, categoriasArca);

  // Proyectar una categoría más baja no es un riesgo.
  const sube = categoriaProyectada === 'EXCEDE_K' || ORDEN_CATEGORIAS.indexOf(categoriaProyectada) > ORDEN_CATEGORIAS.indexOf(cat);
  let nivelRiesgo: Situacion['nivel_riesgo'] = 'bajo';
  if (porcentajeTope >= 100 || (['H', 'I', 'J', 'K'].includes(cat) && porcentajeTope >= 90)) nivelRiesgo = 'alto';
  else if (porcentajeTope >= 80 || sube) nivelRiesgo = 'medio';

  return {
    tope_categoria_actual: topeActual,
    porcentaje_tope: porcentajeTope,
    estado_tope: !ORDEN_CATEGORIAS.includes(cat) ? 'Sin categoría' : facturado12m > topeActual ? 'Excede la categoría' : 'En parámetro',
    categoria_sugerida: categoriaSugerida,
    siguiente_categoria: siguiente,
    margen_hasta_siguiente: dosDecimales(Math.max(0, topeSugerida - facturado12m)),
    diferencia_categoria_actual: dosDecimales(topeActual - facturado12m),
    margen_exclusion_365d: dosDecimales(Math.max(0, topeK - facturado365d)),
    ...cierre,
    promedio_mensual: promedioMensual,
    facturacion_proyectada_cierre: proyectada,
    categoria_proyectada: categoriaProyectada,
    nivel_riesgo: nivelRiesgo,
  };
}

/** Todo junto, a partir de los CSV. Si un CSV no tiene las columnas esperadas, falla en vez de dar $ 0. */
export function calcularSituacionMonotributo(
  csvEmitidos: string,
  categoriaActual: string,
  categoriasArca: Record<string, CategoriaArca>,
  csvRecibidos = '',
  fechaReferencia = new Date(),
): ResultadoCalculoMonotributo {
  const leer = (csv: string) => (csv.trim() ? leerComprobantes(Buffer.from(csv, 'utf-8')) : []);
  const acumulado = acumular(leer(csvEmitidos), leer(csvRecibidos), fechaReferencia);
  return { ...acumulado, ...evaluarSituacion(acumulado.facturado_12m, acumulado.grafico_por_fecha.serie_mensual, categoriaActual, categoriasArca, fechaReferencia, acumulado.facturado_365d) };
}
