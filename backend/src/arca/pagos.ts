import { numero } from './comprobantes';
import type { CategoriaArca, DatosPagosArca, ItemComposicionDeuda } from '@shared/models';

/**
 * Lee lo que muestran CCMA («Cálculo de deuda») y el Portal Monotributo. Las
 * columnas se buscan por su título. Un dato que no aparece o no cierra no se
 * supone: nunca se dice «al día» sin que ARCA lo muestre.
 */

/** Los textos de las celdas, por fila. */
export type Tabla = string[][];

export interface DeudaCcma {
  pendiente_pago: number;
  periodos_adeudados: number;
  composicion_deuda: ItemComposicionDeuda[];
  saldo_a_favor: number;
  /** Lo que se liquidó en el último mes: la cuota vigente, con Ingresos Brutos si lo paga junto. */
  cuota: number | null;
  /** Cada impuesto de esa cuota. */
  cuota_detalle: { concepto: string; importe: number }[];
  /** De esa cuota, el Impuesto Integrado (020): depende solo de la categoría. */
  integrado: number | null;
}

const IMPORTE = String.raw`(-?\s*\$?\s*-?\d[\d.,]*\d|\d)(?![\d/])`;
const llano = (t: string) => t.replace(/[ \s]+/g, ' ').trim();
const clave = (t: string) => llano(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const centavos = (n: number) => Math.round(n * 100);
/** CCMA escribe «55,857.73», y entre paréntesis lo que se debe; el Portal Monotributo, «55.857,73». */
const importe = (t: string): number | null => {
  const s = llano(t).replace(/^\((.*)\)$/, '-$1').replace(/[$\s]/g, '');
  if (!/\d/.test(s)) return null;
  if (/^-?\d{1,3}(,\d{3})*(\.\d{1,2})?$/.test(s)) return Number(s.replace(/,/g, ''));
  try {
    return numero(s);
  } catch {
    return null;
  }
};
/** El valor, solo si todas las apariciones dicen lo mismo. */
const unico = <T>(v: T[]): T | null => (new Set(v).size === 1 ? v[0] : null);
const importes = (t: string, nombre: string) =>
  [...t.matchAll(new RegExp(`(?:${nombre})\\s*:?\\s*${IMPORTE}`, 'gi'))].map((m) => importe(m[1])).filter((n): n is number => n != null);

/** «11/2026», «2026-11» o «202611» → «11/2026». */
export function periodoDe(t: string): string | null {
  const s = llano(t);
  const a = /^(\d{1,2})\s*[/-]\s*(\d{4})$/.exec(s);
  const b = /^(\d{4})\s*[/-]?\s*(\d{2})$/.exec(s);
  const [mes, anio] = a ? [+a[1], a[2]] : b ? [+b[2], b[1]] : [0, ''];
  return mes >= 1 && mes <= 12 ? `${String(mes).padStart(2, '0')}/${anio}` : null;
}

const indiceMes = (p: string) => Number(p.slice(3)) * 12 + Number(p.slice(0, 2));

/** Cuántos meses distintos se deben. */
export const contarPeriodos = (items: ItemComposicionDeuda[]) => new Set(items.filter((i) => i.total > 0).map((i) => i.periodo)).size;

const IMPUESTOS: Record<string, string> = { '020': 'Impuesto Integrado', '021': 'Jubilación', '024': 'Obra Social' };

/** «Impuesto Integrado (020)»; los provinciales, con el nombre que les da CCMA: «Ingresos Brutos Buenos Aires (5095)». */
const nombreImpuesto = (codigo: string, descripcion: string) =>
  `${IMPUESTOS[codigo] ?? (llano(descripcion).replace(/^obligaci[óo]n( mensual)?\s*/i, '') || 'Impuesto')} (${codigo})`;

/** Un impuesto en un mes: sus movimientos, hasta la fila «Saldo». En centavos. */
interface Grupo {
  periodo: string;
  impuesto: string;
  nombre: string;
  vence: Date | null;
  liquidado: number;
  capital: number;
  accesorios: number;
}

const fechaDe = (t: string): Date | null => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(llano(t));
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
};

/** Los movimientos de «Cálculo de deuda», de una o varias páginas (los meses repetidos cuentan una vez). */
function leerGrupos(tablas: Tabla[]): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const tabla of tablas) {
    const iCab = tabla.findIndex((f) => f.some((x) => clave(x) === 'debe') && f.some((x) => clave(x) === 'haber'));
    if (iCab < 0) continue;
    const cab = tabla[iCab].map(clave);
    const col = (re: RegExp, nombre: string) => {
      const i = cab.findIndex((x) => re.test(x));
      if (i < 0) throw new Error(`CCMA cambió: falta la columna «${nombre}».`);
      return i;
    };
    const c = {
      periodo: col(/^periodo/, 'Período'), impuesto: col(/^impuesto/, 'Impuesto'), sub: col(/^sub/, 'Subcpto'), detalle: col(/^descripcion/, 'Descripción'),
      fecha: col(/^fecha/, 'Fecha Movimiento'), debe: col(/^debe$/, 'Debe'), haber: col(/^haber$/, 'Haber'), saldo: col(/^saldo/, 'Saldo'),
    };
    let g: Grupo | null = null;
    // Entre fila y fila hay otras, ocultas y más cortas.
    for (const fila of tabla.slice(iCab + 1).filter((f) => f.length === cab.length)) {
      const periodo = periodoDe(fila[c.periodo]);
      if (!periodo) continue;
      const monto = (t: string) => {
        if (!llano(t)) return 0;
        const n = importe(t);
        if (n == null) throw new Error(`CCMA cambió: no se entiende el importe «${llano(t)}».`);
        return centavos(n);
      };
      if (clave(fila[c.detalle]) === 'saldo') {
        // El saldo es negativo si se debe: tiene que ser lo que dan los movimientos.
        if (!g || g.periodo !== periodo || Math.abs(monto(fila[c.saldo]) + g.capital + g.accesorios) > 1) throw new Error(`En CCMA, los movimientos de ${periodo} no dan el saldo que muestra: no se usan.`);
        grupos.set(`${g.periodo}|${g.impuesto}`, g);
        g = null;
        continue;
      }
      const impuesto = llano(fila[c.impuesto]);
      if (g && (g.periodo !== periodo || g.impuesto !== impuesto)) throw new Error(`En CCMA falta el saldo de ${g.periodo}: no se usa.`);
      g ??= { periodo, impuesto, nombre: '', vence: null, liquidado: 0, capital: 0, accesorios: 0 };
      const neto = monto(fila[c.debe]) - monto(fila[c.haber]);
      // 051 y 052 son intereses; 019 (obligación y pagos), 078 (ajustes) y 027 (pago a cuenta) van contra el capital.
      if (/^0?5[12]$/.test(llano(fila[c.sub]))) g.accesorios += neto;
      else g.capital += neto;
      if (/^obligacion/.test(clave(fila[c.detalle]))) {
        g.nombre = nombreImpuesto(impuesto, fila[c.detalle]);
        g.vence = fechaDe(fila[c.fecha]);
        g.liquidado += neto;
      }
      g.nombre ||= nombreImpuesto(impuesto, '');
    }
  }
  return [...grupos.values()];
}

/** `null`: la pantalla no muestra ni una deuda ni que no la haya. Falla si los números no cierran. */
export function leerCcma(tablas: Tabla[], texto: string, hoy = new Date()): DeudaCcma | null {
  const t = llano(texto);
  const deudor = unico(importes(t, 'total saldo deudor'));
  const acreedor = unico(importes(t, 'total saldo acreedor')) ?? 0;
  const grupos = leerGrupos(tablas);
  if (deudor == null) return null;

  const ultimo = Math.max(...grupos.filter((g) => g.liquidado > 0).map((g) => indiceMes(g.periodo)));
  const delUltimo = (gs: Grupo[]) => gs.filter((g) => indiceMes(g.periodo) === ultimo).reduce((a, g) => a + g.liquidado, 0) / 100 || null;
  const cuota = delUltimo(grupos);
  const cuota_detalle = grupos.filter((g) => g.liquidado > 0 && indiceMes(g.periodo) === ultimo).sort((a, b) => Number(a.impuesto) - Number(b.impuesto)).map((g) => ({ concepto: g.nombre, importe: g.liquidado / 100 }));
  const integrado = delUltimo(grupos.filter((g) => g.impuesto.padStart(3, '0') === '020'));
  if (deudor === 0) return { pendiente_pago: 0, saldo_a_favor: acreedor, periodos_adeudados: 0, composicion_deuda: [], cuota, cuota_detalle, integrado };

  const vencido = (g: Grupo) => !g.vence || g.vence < new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const item = (g: Grupo): ItemComposicionDeuda => {
    const [capital, intereses] = [Math.max(0, g.capital), Math.max(0, g.accesorios)];
    return { periodo: g.periodo, concepto: g.nombre, capital: capital / 100, intereses: intereses / 100, total: (capital + intereses) / 100 };
  };
  const suma = (gs: Grupo[]) => gs.reduce((a, g) => a + centavos(item(g).total), 0);
  const neto = (gs: Grupo[]) => gs.reduce((a, g) => a + g.capital + g.accesorios, 0);
  // Tiene que dar el total de ARCA, que puede incluir o no lo que todavía no venció, y hasta qué vencimiento:
  // el 21/12 suma el Monotributo que vence ese día, pero no Autónomos del mismo mes, que vence en enero.
  const cierra = (gs: Grupo[]) => Math.abs(suma(gs) - centavos(deudor)) <= 5 || Math.abs(neto(gs) - centavos(deudor) + centavos(acreedor)) <= 5;
  const porVencer = [...new Set(grupos.filter((g) => !vencido(g)).map((g) => g.vence!.getTime()))].sort((a, b) => b - a);
  const usados = [...porVencer.map((tope) => grupos.filter((g) => !g.vence || g.vence.getTime() <= tope)), grupos.filter(vencido)].find(cierra);
  if (!usados) {
    const pesos = (n: number) => `$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const meses = new Set(grupos.map((g) => g.periodo)).size;
    throw new Error(`Los ${meses} meses leídos en CCMA suman ${pesos(suma(grupos) / 100)} y ARCA informa ${pesos(deudor)}: no se usan.`);
  }
  const orden = (a: Grupo, b: Grupo) => indiceMes(b.periodo) - indiceMes(a.periodo) || Number(a.impuesto) - Number(b.impuesto);
  const deudas = usados.filter((g) => item(g).total > 0).sort(orden);
  // El mes que todavía no venció puede estar en el total, pero no es un período adeudado.
  return { pendiente_pago: deudor, saldo_a_favor: acreedor, periodos_adeudados: contarPeriodos(deudas.filter(vencido).map(item)), composicion_deuda: deudas.map(item), cuota, cuota_detalle, integrado };
}

export interface DatosMonotributo {
  categoria_vigente: string | null;
  cuota_mensual: number | null;
  debito_automatico: 'SI' | 'NO' | null;
}

export function leerMonotributo(texto: string): DatosMonotributo {
  const t = llano(texto);
  const adherido = 'adherid[oa] (?:al?|en) (?:el )?d[ée]bito autom[áa]tico';
  const no = new RegExp(`no (?:est[áa]s? |se encuentra |pose[ée]s? )?${adherido}|d[ée]bito autom[áa]tico\\s*:?\\s*no(?![\\wáéíóúñ])`, 'i').test(t);
  const si = new RegExp(`(?<!no )(?<!no est[áa]s? )(?<!no se encuentra )${adherido}|d[ée]bito autom[áa]tico\\s*:?\\s*(?:s[íi]|activo|adherido)(?![\\wáéíóúñ])`, 'i').test(t);
  // El cuadro «Débito Automático» le ofrece adherirse a quien no lo tiene; si el cuadro no está, tampoco lo tiene.
  const cuadro = /D[ée]bito Autom[áa]tico(?! o )(.{0,600}?)(?:Factura Electr[óo]nica|$)/.exec(t)?.[1];
  const ofrece = cuadro != null && /pod[ée]s pagar .{0,40}mediante d[ée]bito|adherirme/i.test(cuadro);
  // La letra va en mayúscula: «categoría a la que…» no es la A.
  const letras = [...t.matchAll(/(?:[Cc]ategor[íi]a|CATEGOR[ÍI]A)(?:\s+(?:[Aa]ctual|[Vv]igente|ACTUAL|VIGENTE))?\s*:?\s*([A-K])(?![\wáéíóúñÁÉÍÓÚÑ])/g)].map((m) => m[1]);
  // El encabezado («Categoría E LOCACIONES DE SERVICIOS») manda sobre otras menciones, como el tope de la siguiente.
  const encabezado = [...t.matchAll(/(?<![\wÁÉÍÓÚÑ])([A-K])\s+(?:LOCACI[ÓO]N|PRESTACI[ÓO]N|SERVICIOS|VENTAS? DE)/g)].map((m) => m[1]);
  const categoria = unico(encabezado) ?? unico(letras);
  return {
    categoria_vigente: categoria,
    cuota_mensual: unico(importes(t, 'importe a pagar es|cuota mensual|pago mensual|importe mensual|(?:valor|importe|monto) de (?:la |tu )?cuota(?: mensual)?')),
    debito_automatico: si && !no && !ofrece ? 'SI' : no || ofrece || (categoria && cuadro == null) ? 'NO' : null,
  };
}

/** La categoría en una respuesta JSON del portal, solo si todas las que trae son la misma (no una lista de categorías). */
export function categoriaDeJson(json: unknown): string | null {
  const letras: string[] = [];
  const ver = (v: unknown, campo = ''): void => {
    if (Array.isArray(v)) v.forEach((x) => ver(x, campo));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => ver(x, k));
    else if (typeof v === 'string') {
      const m = /categoria/i.test(campo) && !/proyect|suger|nueva|anterior/i.test(campo) && /^\s*(?:categor[ií]a\s+)?([A-K])(?:\s+(?:LOCAC|PREST|SERV|VENTA).*)?\s*$/i.exec(v);
      if (m) letras.push(m[1].toUpperCase());
      // ASP.NET devuelve el JSON como texto dentro de «d».
      else if (/^\s*[{[]/.test(v)) {
        try { ver(JSON.parse(v), campo); } catch { /* no era JSON */ }
      }
    }
  };
  ver(json);
  return unico(letras);
}

/**
 * La letra según lo que se paga: primero por el Impuesto Integrado, que la identifica siempre;
 * la cuota total puede traer Ingresos Brutos o no llevar aportes. Si no es una sola, null.
 */
export function categoriaPorCuota(integrado: number | null, cuota: number | null, categorias: CategoriaArca[]): string | null {
  const buscar = (monto: number | null, margen: number, valores: (c: CategoriaArca) => number[]) =>
    monto ? unico(categorias.filter((c) => valores(c).some((v) => Math.abs(v - monto) <= margen)).map((c) => c.letra)) : null;
  const impuesto = (c: CategoriaArca) => [c.impuestoServicios, c.impuestoBienes];
  return buscar(integrado, 1, impuesto) ?? buscar(cuota, 50, (c) => [c.totalServicios, c.totalBienes, ...impuesto(c)]);
}

/** Qué hace: lo dice el encabezado del portal; si no, el Impuesto Integrado, que cambia según la actividad desde la C. */
export function actividadDe(pantalla: string, categoria: string | null, integrado: number | null, categorias: CategoriaArca[]): 'Servicios' | 'Venta de cosas muebles' | null {
  const t = llano(pantalla);
  const servicios = /(?<![\wÁÉÍÓÚÑ])[A-K]\s+(?:LOCACI[ÓO]N|PRESTACI[ÓO]N|SERVICIOS)/.test(t);
  const bienes = /(?<![\wÁÉÍÓÚÑ])[A-K]\s+VENTAS? DE/.test(t);
  if (servicios !== bienes) return servicios ? 'Servicios' : 'Venta de cosas muebles';
  const c = categorias.find((x) => x.letra === categoria);
  if (!c || !integrado) return null;
  const [s, b] = [c.impuestoServicios, c.impuestoBienes].map((v) => Math.abs(v - integrado) <= 1);
  return s === b ? null : s ? 'Servicios' : 'Venta de cosas muebles';
}

export const pagosVacios = (estado: DatosPagosArca['estado'], mensaje_estado?: string): DatosPagosArca => ({
  estado,
  ...(mensaje_estado ? { mensaje_estado } : {}),
  actualizada_en: '',
  categoria_vigente: null,
  cuota_mensual: 0,
  debito_automatico: null,
  pendiente_pago: 0,
  periodos_adeudados: 0,
 
  composicion_deuda: [],
});

/** Si la lectura nueva falló, se conserva lo último que se leyó bien, con el motivo. */
export function unirPagos(previo: DatosPagosArca | null | undefined, nuevo: DatosPagosArca | null | undefined): DatosPagosArca | null {
  if (!nuevo) return previo ?? null;
  if (nuevo.estado === 'ok' || !previo?.actualizada_en) return nuevo;
  return { ...previo, estado: nuevo.estado, mensaje_estado: nuevo.mensaje_estado };
}
