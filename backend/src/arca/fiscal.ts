import { acumular, cierreSemestre, claveMes, CODIGOS_NOTA_CREDITO, evaluarSituacion, ORDEN_CATEGORIAS, periodo365d, periodoCerrado, periodosDescarga } from './motor';
import type { ComprobantesPorTipo, Evaluacion, Recategorizacion, ReporteQuincenal, ResumenQuincena, RiesgoSubir, SeriesFacturacion } from '@shared/models';

/**
 * Las métricas de un cliente, en la forma en que las usan la app y el mail. Las
 * cuentas las hace `motor.ts`.
 */

export interface Comprobante {
  fecha: Date;
  tipo: number;
  /** 1 si está en pesos. */
  tipoCambio: number;
  total: number;
  puntoVenta?: number;
  numero?: number;
  /** A quién se emitió, o quién lo emitió. */
  contraparte?: string;
  /** El período del servicio. null: no tiene (venta de bienes). Si falta, no se sabe. */
  periodo?: { desde: Date; hasta: Date } | null;
}

const signoDe = (tipo: number): 1 | -1 => (CODIGOS_NOTA_CREDITO.has(tipo) ? -1 : 1);

const NOMBRES: Record<number, string> = {
  1: 'Factura A', 2: 'Nota de Débito A', 3: 'Nota de Crédito A', 4: 'Recibo A',
  6: 'Factura B', 7: 'Nota de Débito B', 8: 'Nota de Crédito B', 9: 'Recibo B',
  11: 'Factura C', 12: 'Nota de Débito C', 13: 'Nota de Crédito C', 15: 'Recibo C',
  19: 'Factura E', 20: 'Nota de Débito E', 21: 'Nota de Crédito E',
  51: 'Factura M', 52: 'Nota de Débito M', 53: 'Nota de Crédito M', 54: 'Recibo M',
  60: 'Cuenta de Venta y Líquido Producto A', 61: 'Cuenta de Venta y Líquido Producto B', 63: 'Liquidación A', 64: 'Liquidación B',
  81: 'Tique Factura A', 82: 'Tique Factura B', 83: 'Tique', 111: 'Tique Factura C',
  201: 'Factura de Crédito MiPyME A', 202: 'Nota de Débito MiPyME A', 203: 'Nota de Crédito MiPyME A',
  206: 'Factura de Crédito MiPyME B', 207: 'Nota de Débito MiPyME B', 208: 'Nota de Crédito MiPyME B',
  211: 'Factura de Crédito MiPyME C', 212: 'Nota de Débito MiPyME C', 213: 'Nota de Crédito MiPyME C',
};
export const nombreTipo = (t: number) => NOMBRES[t] ?? `Tipo ${t}`;

const aa = (n: number) => String(n).padStart(2, '0');
export const isoDia = (d: Date) => `${claveMes(d)}-${aa(d.getDate())}`;
const DIA = 86_400_000;
/** Los importes se suman en centavos: así no se arrastran errores de redondeo. */
const centavos = (c: Comprobante) => Math.round(c.total * c.tipoCambio * 100);

export interface Facturacion {
  facturado_12m: number;
  facturado_365d: number;
  facturado_cierre: { cierre: string; total: number } | null;
  /** Los últimos 30 días del período. */
  facturado_ultimo_mes: number;
  series: SeriesFacturacion;
  comprobantes: ComprobantesPorTipo[];
  reporte: ReporteQuincenal;
}

/** La última quincena completa: hasta el día 15, la segunda del mes anterior; después, la primera de este. */
export function quincenaAnterior(hoy = new Date()): { desde: Date; hasta: Date } {
  const [a, m] = [hoy.getFullYear(), hoy.getMonth()];
  return hoy.getDate() > 15 ? { desde: new Date(a, m, 1), hasta: new Date(a, m, 15) } : { desde: new Date(a, m - 1, 16), hasta: new Date(a, m, 0) };
}

function resumirQuincena(lista: Comprobante[], { desde, hasta }: { desde: Date; hasta: Date }, sinNombre: string): ResumenQuincena {
  const suyos = lista.filter((c) => c.fecha >= desde && c.fecha.getTime() < hasta.getTime() + DIA);
  const tipos = new Map<number, number>();
  for (const c of suyos) tipos.set(c.tipo, (tipos.get(c.tipo) ?? 0) + 1);
  const numero = (c: Comprobante) => `${String(c.puntoVenta ?? 0).padStart(5, '0')}-${String(c.numero ?? 0).padStart(8, '0')}`;
  return {
    tipos: [...tipos].sort((p, q) => p[0] - q[0]).map(([t, cantidad]) => ({ nombre: nombreTipo(t), cantidad })),
    total: suyos.reduce((n, c) => n + signoDe(c.tipo) * centavos(c), 0) / 100,
    ultimos: suyos
      .sort((x, y) => y.fecha.getTime() - x.fecha.getTime() || (y.puntoVenta ?? 0) - (x.puntoVenta ?? 0) || (y.numero ?? 0) - (x.numero ?? 0))
      .slice(0, 5)
      .map((c) => ({ fecha: isoDia(c.fecha), nombre: nombreTipo(c.tipo), numero: numero(c), monto: (signoDe(c.tipo) * centavos(c)) / 100, contraparte: c.contraparte ?? sinNombre })),
  };
}

/** `recibidos`: null si no se leyeron (los gastos quedan en 0). */
export function calcularFacturacion(emitidos: Comprobante[], recibidos: Comprobante[] | null = null, hoy = new Date()): Facturacion {
  const a = acumular(emitidos, recibidos ?? [], hoy);
  const quincena = quincenaAnterior(hoy);
  const { desde, hasta } = periodo365d(hoy);
  const hace30 = new Date(hasta.getFullYear(), hasta.getMonth(), hasta.getDate() - 29);
  const tipos = new Map<number, { cantidad: number; c: number }>();
  let ultimo = 0;
  const cerrado = periodoCerrado(hoy);
  // Pasado el segundo mes, lo que se baja ya no llega al principio de esa ventana.
  const cubre = periodosDescarga(hoy)[1].desde <= cerrado.desde;
  const alCierre = emitidos.filter((c) => c.fecha >= cerrado.desde && c.fecha.getTime() < cerrado.hasta.getTime() + DIA).reduce((n, c) => n + signoDe(c.tipo) * centavos(c), 0) / 100;
  // El detalle por tipo cuenta los últimos 365 días.
  for (const x of emitidos.filter((c) => c.fecha >= desde && c.fecha.getTime() < hasta.getTime() + DIA)) {
    const t = tipos.get(x.tipo) ?? { cantidad: 0, c: 0 };
    tipos.set(x.tipo, { cantidad: t.cantidad + 1, c: t.c + centavos(x) });
    if (x.fecha >= hace30) ultimo += signoDe(x.tipo) * centavos(x);
  }
  return {
    facturado_12m: a.facturado_12m,
    facturado_365d: a.facturado_365d,
    facturado_cierre: cubre ? { cierre: isoDia(cerrado.hasta), total: alCierre } : null,
    facturado_ultimo_mes: ultimo / 100,
    series: {
      mensual: a.grafico_por_fecha.serie_mensual, ...a.grafico_por_fecha.resumen_periodos, con_gastos: recibidos !== null,
      devengada: {
        mensual: a.grafico_devengada.serie_mensual, ...a.grafico_devengada.resumen_periodos,
        con_periodo: [...emitidos, ...(recibidos ?? [])].filter((c) => c.periodo).length,
        multi_mes: emitidos.filter((c) => c.periodo && claveMes(c.periodo.desde) !== claveMes(c.periodo.hasta)).length,
        sin_revisar: emitidos.filter((c) => c.periodo === undefined).length,
      },
    },
    comprobantes: [...tipos].sort((p, q) => p[0] - q[0]).map(([tipo, t]) => ({ tipo, nombre: nombreTipo(tipo), cantidad: t.cantidad, total: t.c / 100, computa: signoDe(tipo) })),
    reporte: {
      quincena: { desde: isoDia(quincena.desde), hasta: isoDia(quincena.hasta) },
      emitidos: resumirQuincena(emitidos, quincena, 'Cons. Final'),
      recibidos: recibidos && resumirQuincena(recibidos, quincena, 'Sin nombre'),
    },
  };
}

/** El semestre en curso: cierra el 30 de junio o el 31 de diciembre. */
export function semestre(hoy = new Date()): Pick<Recategorizacion, 'inicio' | 'cierre' | 'dias_restantes' | 'avance'> {
  const { cierre_semestre, dias_restantes } = cierreSemestre(hoy);
  const [d, m, a] = cierre_semestre.split('/').map(Number);
  const inicio = new Date(a, m - 6, 1);
  const cierre = new Date(a, m - 1, d);
  const largo = Math.round((cierre.getTime() - inicio.getTime()) / DIA);
  return { inicio: isoDia(inicio), cierre: isoDia(cierre), dias_restantes, avance: Math.round((1 - dias_restantes / largo) * 1000) / 10 };
}

/**
 * Riesgo de subir: cuánto se avanzó dentro de la categoría actual, del tope de la anterior al propio.
 * «Muy bajo» y «bajo» coinciden con lo que mostraba Acont; los cortes de «medio» y «alto» son nuestros.
 */
function riesgoDeSubir(facturado: number, categoria: string, proyectada: string, topes: Record<string, number>): RiesgoSubir | null {
  const i = ORDEN_CATEGORIAS.indexOf(categoria);
  const tope = topes[categoria];
  if (i < 0 || !tope || facturado > tope) return null;
  const piso = topes[ORDEN_CATEGORIAS[i - 1]] ?? 0;
  const avance = (facturado - piso) / (tope - piso);
  if (avance >= 0.95) return 'alto';
  const sube = proyectada === 'EXCEDE_K' || ORDEN_CATEGORIAS.indexOf(proyectada) > i;
  return sube || avance >= 0.9 ? 'medio' : avance >= 0.75 ? 'bajo' : 'muy bajo';
}

/** Compara lo facturado con las escalas vigentes. Sin categoría o sin lectura no hay riesgo que calcular. */
export function evaluar(facturado: number | null, series: SeriesFacturacion | null, categoria: string | null | undefined, topes: Record<string, number>, hoy = new Date(), facturado365d = facturado): Evaluacion {
  const tope = (categoria && topes[categoria]) || null;
  const escalas = Object.fromEntries(Object.entries(topes).map(([l, t]) => [l, { tope_ingresos: t }]));
  const s = evaluarSituacion(facturado ?? 0, series?.mensual ?? [], categoria ?? '', escalas, hoy, facturado365d ?? facturado ?? 0);
  const leido = facturado != null;
  const conTope = leido && tope != null;
  // La barra va del tope de la categoría anterior al de la que corresponde por lo facturado.
  const letra = s.categoria_sugerida === 'EXCEDE_K' ? 'K' : s.categoria_sugerida;
  const anterior = ORDEN_CATEGORIAS[ORDEN_CATEGORIAS.indexOf(letra) - 1] ?? null;
  const piso = (anterior && topes[anterior]) || 0;
  const avance = leido && topes[letra] ? Math.min(100, Math.max(0, ((facturado - piso) / (topes[letra] - piso)) * 100)) : 0;
  return {
    tope_actual: tope,
    porcentaje_tope: conTope ? s.porcentaje_tope : null,
    categoria_sugerida: leido ? s.categoria_sugerida : null,
    siguiente_categoria: leido ? s.siguiente_categoria : null,
    margen_categoria_siguiente: leido ? s.margen_hasta_siguiente : null,
    diferencia_categoria_actual: conTope ? s.diferencia_categoria_actual : null,
    margen_exclusion_365d: leido ? s.margen_exclusion_365d : null,
    escala: leido && topes[letra] ? { letra, anterior, siguiente: s.siguiente_categoria, avance: Math.round(avance * 100) / 100 } : null,
    recategorizacion: {
      ...semestre(hoy),
      estado: leido && s.estado_tope === 'Sin categoría' ? 'Sin categoría' : !conTope ? null : s.estado_tope === 'En parámetro' ? 'En parámetro' : 'Categoría excedida',
      promedio_mensual: leido ? s.promedio_mensual : null,
      facturacion_proyectada: leido ? s.facturacion_proyectada_cierre : null,
      categoria_proyectada: leido ? s.categoria_proyectada : null,
      riesgo: leido && categoria ? riesgoDeSubir(facturado, categoria, s.categoria_proyectada, topes) : null,
    },
    nivel_riesgo: conTope ? s.nivel_riesgo : 'sin_datos',
  };
}
