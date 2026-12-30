import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DATA_DIR } from '../config';
import type { CategoriaArca, CategoriasArca, ReferenciaArca } from '@shared/models';
import type { RespaldoIpc } from './ipcIndecService';

/**
 * «Montos y categorías vigentes» del Monotributo, leídos de la página pública
 * de ARCA. Se vuelve a consultar al abrir el apartado si pasó más de una hora;
 * si ARCA no responde se muestran los últimos valores leídos (data/).
 */

export const URL_CATEGORIAS = 'https://www.afip.gob.ar/monotributo/categorias.asp';
const RUTA = join(DATA_DIR, 'categorias_arca.json');
/** Cada tabla distinta que publicó ARCA, para auditoría. */
const RUTA_HISTORIAL = join(DATA_DIR, 'categorias_historial.json');
const VIGENCIA_MS = 60 * 60_000;

/** Sin etiquetas ni espacios repetidos (conserva el de las puntas). */
const plano = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&sup2;/gi, '²')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ');
const texto = (html: string) => plano(html).trim();

/** Solo se enlaza a sitios de ARCA. */
function enlaceArca(href: string): string | undefined {
  try {
    const u = new URL(href.replace(/&amp;/g, '&'), URL_CATEGORIAS);
    return u.protocol === 'https:' && /(^|\.)(afip|arca)\.gob\.ar$/.test(u.hostname) ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** Las «Referencias» que están debajo del cuadro: párrafos y sus listas. */
export function leerReferencias(pagina: string): ReferenciaArca[] {
  const html = pagina.replace(/<!--[\s\S]*?-->/g, '');
  const zona = /<div[^>]*class="referencias"[^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1] ?? '';
  const refs: ReferenciaArca[] = [];
  for (const [, etiqueta, dentro] of zona.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (etiqueta.toLowerCase() === 'li') {
      refs.at(-1)?.items.push(texto(dentro));
      continue;
    }
    const partes: ReferenciaArca['partes'] = [];
    let desde = 0;
    for (const a of dentro.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      partes.push({ texto: plano(dentro.slice(desde, a.index)) });
      const enlace = enlaceArca(a[1]);
      partes.push({ texto: plano(a[2]), ...(enlace ? { enlace } : {}) });
      desde = a.index + a[0].length;
    }
    partes.push({ texto: plano(dentro.slice(desde)) });
    const conTexto = partes.filter((p) => p.texto);
    if (conTexto.length) refs.push({ partes: conTexto, items: [] });
  }
  return refs;
}

/** Lee la tabla por el `headers` de cada celda (no por su posición). Si falta algo, falla: no se inventan valores. */
export function leerTablaArca(pagina: string): Pick<CategoriasArca, 'vigenteDesde' | 'categorias'> {
  const html = pagina.replace(/<!--[\s\S]*?-->/g, '');
  const vigenteDesde = /Valores de aplicaci(?:ó|&oacute;)n desde el\s*(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(html)?.[1] ?? null;
  const tabla = (html.match(/<table[\s\S]*?<\/table>/gi) ?? []).find((t) => /th_ing_br/.test(t));
  if (!tabla) throw new Error('La página de ARCA cambió: no se encontró la tabla de categorías.');

  const categorias: CategoriaArca[] = [];
  for (const [, fila] of tabla.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const letra = texto(/<th[^>]*scope="row"[^>]*>([\s\S]*?)<\/th>/i.exec(fila)?.[1] ?? '');
    if (!/^[A-Z]$/.test(letra)) continue;
    const celdas = new Map<string, string>();
    for (const [, headers, valor] of fila.matchAll(/<td[^>]*headers="([^"]*)"[^>]*>([\s\S]*?)<\/td>/gi)) {
      // «th_A_t15 th_imp_int_t15 th_imp_int_loc_t15» → «th_imp_int_loc»
      celdas.set(headers.trim().split(/\s+/).at(-1)!.replace(/_t\d+$/, ''), texto(valor));
    }
    const dato = (id: string) => {
      const v = celdas.get(id);
      if (!v) throw new Error(`La página de ARCA cambió: falta un dato de la categoría ${letra}.`);
      return v;
    };
    const monto = (id: string) => {
      const m = /^\$\s*(\d[\d.]*(?:,\d+)?)$/.exec(dato(id));
      if (!m) throw new Error(`La página de ARCA cambió: no se entiende un importe de la categoría ${letra}.`);
      return Number(m[1].replace(/\./g, '').replace(',', '.'));
    };
    categorias.push({
      letra,
      ingresosBrutos: monto('th_ing_br'),
      superficie: dato('th_sup_af'),
      energia: dato('th_energ'),
      alquileres: monto('th_alq'),
      precioUnitario: monto('th_venta_cosas_muebles'),
      impuestoServicios: monto('th_imp_int_loc'),
      impuestoBienes: monto('th_imp_int_ven'),
      sipa: monto('th_ap_sipa'),
      obraSocial: monto('th_ap_obra_soc'),
      totalServicios: monto('th_total_loc'),
      totalBienes: monto('th_total_ven'),
    });
  }
  if (!categorias.length) throw new Error('La página de ARCA cambió: la tabla de categorías está vacía.');
  return { vigenteDesde, categorias };
}

let enCurso: Promise<CategoriasArca> | null = null;
let escritura: Promise<unknown> = Promise.resolve();

const leerArchivo = () => readFile(RUTA, 'utf-8').then((t) => JSON.parse(t) as Record<string, unknown>).catch(() => null);

/** Cambia solo esas claves del archivo, de a una escritura por vez: las escalas y el IPC no se pisan. */
function guardarEnArchivo(parche: Record<string, unknown>): Promise<void> {
  const r = escritura.then(async () => writeFile(RUTA, JSON.stringify({ ...(await leerArchivo()), ...parche }, null, 2), 'utf-8'));
  escritura = r.catch(() => undefined);
  return r;
}

export const guardarRespaldoIpc = (ipc_cache: RespaldoIpc) => guardarEnArchivo({ ipc_cache });

export async function leerRespaldoIpc(): Promise<RespaldoIpc | null> {
  const r = (await leerArchivo())?.['ipc_cache'] as RespaldoIpc | undefined;
  return r?.consultado && Array.isArray(r.meses) ? r : null;
}

async function consultar(): Promise<CategoriasArca> {
  const r = await fetch(URL_CATEGORIAS, { signal: AbortSignal.timeout(20_000) }).catch(() => {
    throw new Error('No se pudo conectar con ARCA.');
  });
  if (!r.ok) throw new Error(`ARCA respondió con un error (${r.status}).`);
  const pagina = await r.text();
  const datos: CategoriasArca = { ...leerTablaArca(pagina), referencias: leerReferencias(pagina), consultada: new Date().toISOString(), fuente: URL_CATEGORIAS };
  const topes = Object.fromEntries(datos.categorias.map((c) => [c.letra, { tope_ingresos: c.ingresosBrutos }]));
  await guardarEnArchivo({ ...datos, topes }).catch(() => undefined);
  await anotarHistorial(datos).catch((e: Error) => console.error('Historial de categorías:', e.message));
  return datos;
}

type Vigencia = Pick<CategoriasArca, 'vigenteDesde' | 'categorias'> & { detectada: string };

/** Suma la tabla si cambió algún valor respecto de la última anotada; si no, null. */
export function sumarVigencia(historial: Vigencia[], d: CategoriasArca): Vigencia[] | null {
  const ultima = historial.at(-1);
  if (ultima && ultima.vigenteDesde === d.vigenteDesde && JSON.stringify(ultima.categorias) === JSON.stringify(d.categorias)) return null;
  return [...historial, { vigenteDesde: d.vigenteDesde, detectada: d.consultada, categorias: d.categorias }];
}

async function anotarHistorial(d: CategoriasArca): Promise<void> {
  const previo = await readFile(RUTA_HISTORIAL, 'utf-8').catch(() => '[]');
  const nuevo = sumarVigencia(JSON.parse(previo) as Vigencia[], d);
  if (nuevo) await writeFile(RUTA_HISTORIAL, JSON.stringify(nuevo, null, 2), 'utf-8');
}

/** Consulta diaria, aunque nadie abra la pantalla de montos. */
export function iniciarConsultaDiaria(): void {
  const tic = () => void categoriasArca(true).then((d) => d.error && console.error('Categorías de ARCA:', d.error), (e: Error) => console.error('Categorías de ARCA:', e.message));
  tic();
  setInterval(tic, 24 * 60 * 60_000).unref();
}

export async function categoriasArca(forzar = false): Promise<CategoriasArca> {
  const guardada = await readFile(RUTA, 'utf-8')
    .then((t) => JSON.parse(t) as CategoriasArca)
    // Puede tener solo el respaldo del IPC.
    .then((d) => (d.categorias ? d : null))
    .catch(() => null);
  // (La copia de una versión anterior no tiene las referencias: se vuelve a consultar.)
  if (!forzar && guardada?.referencias && Date.now() - Date.parse(guardada.consultada) < VIGENCIA_MS) return guardada;
  try {
    enCurso ??= consultar().finally(() => (enCurso = null));
    return await enCurso;
  } catch (e) {
    if (!guardada) throw e;
    return { ...guardada, error: (e as Error).message };
  }
}
