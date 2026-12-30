import { guardarRespaldoIpc, leerRespaldoIpc } from './categorias-arca';
import type { AjusteIpc, IpcMensual } from '@shared/models';

/**
 * Inflación mensual del INDEC (IPC nacional, nivel general). Con ella se estiman los
 * topes de la próxima recategorización. Sale del archivo que publica el propio INDEC
 * el día del anuncio; la API de Series de Tiempo tarda más en cargar el último mes y
 * queda de respaldo.
 */

export const URL_INDEC = 'https://www.indec.gob.ar/ftp/cuadros/economia/serie_ipc_divisiones.csv';
export const URL_IPC = 'https://apis.datos.gob.ar/series/api/series/?ids=145.3_INGNACUAL_DICI_M_38&limit=12&sort=desc&format=json';
/** Cada cuánto se vuelve a consultar: el mes nuevo aparece el mismo día que sale. */
const VIGENCIA = 6 * 60 * 60_000;
/** Si la consulta falló, cuánto se espera para volver a probar. */
const REINTENTO = 10 * 60_000;
const NOMBRES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export interface RespaldoIpc {
  /** ISO de la última consulta buena. */
  consultado: string;
  /** Del más viejo al más nuevo. */
  meses: IpcMensual[];
}

/** El archivo del INDEC: «0;NIVEL GENERAL;…;202611;12958,5;1,5;32;Nacional» → { mes: «2026-11», porcentaje: 1.5 }. Si no se entiende, falla. */
export function leerCsvIndec(csv: string): IpcMensual[] {
  const [cabeza, ...filas] = csv.split(/\r?\n/).map((l) => l.split(';').map((x) => x.trim().replace(/^"|"$/g, '')));
  const [codigo, periodo, variacion, region] = ['Codigo', 'Periodo', 'v_m_IPC', 'Region'].map((n) => cabeza.indexOf(n));
  if ([codigo, periodo, variacion, region].includes(-1)) throw new Error('el archivo del INDEC cambió el formato');
  const meses = filas
    .filter((f) => f[codigo] === '0' && f[region] === 'Nacional')
    .sort((a, b) => a[periodo].localeCompare(b[periodo]))
    .slice(-12)
    .map((f) => {
      const porcentaje = Number(f[variacion].replace(',', '.') || NaN);
      if (!/^\d{4}(0[1-9]|1[0-2])$/.test(f[periodo]) || !(Math.abs(porcentaje) < 100)) throw new Error('el archivo del INDEC cambió el formato');
      return { mes: `${f[periodo].slice(0, 4)}-${f[periodo].slice(4)}`, porcentaje };
    });
  if (!meses.length) throw new Error('el archivo del INDEC no trajo el nivel general nacional');
  return meses;
}

/** La respuesta de la API: [«2026-10-01», 0.0217] → { mes: «2026-10», porcentaje: 2.17 }. Si no se entiende, falla. */
export function leerSerie(json: unknown): IpcMensual[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data) || !data.length) throw new Error('la API del INDEC no devolvió datos');
  return data
    .map((fila) => {
      const [fecha, valor] = Array.isArray(fila) ? fila : [];
      // Una variación mensual fuera de este rango es un cambio de unidad o de serie, no inflación.
      if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-01$/.test(fecha) || typeof valor !== 'number' || Math.abs(valor) >= 1) throw new Error('la API del INDEC cambió el formato');
      return { mes: fecha.slice(0, 7), porcentaje: Math.round(valor * 100 * 1e6) / 1e6 };
    })
    .sort((a, b) => a.mes.localeCompare(b.mes));
}

/**
 * La inflación acumulada del semestre en curso (Ene-Jun o Jul-Dic) con lo publicado
 * hasta hoy: Π (1 + p/100), con un decimal por mes, como lo publica el INDEC. `null` si todavía no salió ningún mes del semestre.
 */
export function ajusteDelSemestre(r: RespaldoIpc, hoy = new Date(), desactualizado = false): AjusteIpc | null {
  const primero = hoy.getMonth() < 6 ? 0 : 6;
  const meses: IpcMensual[] = [];
  // Corta en el primer mes que falta: no se saltea ninguno.
  for (let i = primero; i < primero + 6; i++) {
    const m = r.meses.find((x) => x.mes === `${hoy.getFullYear()}-${String(i + 1).padStart(2, '0')}`);
    if (!m) break;
    meses.push({ ...m, porcentaje: Math.round(m.porcentaje * 10) / 10 });
  }
  if (!meses.length) return null;
  const factor = meses.reduce((a, m) => a * (1 + m.porcentaje / 100), 1);
  const nombre = (m: IpcMensual) => NOMBRES[Number(m.mes.slice(5)) - 1];
  const [a, b] = [nombre(meses[0]), nombre(meses.at(-1)!)];
  return {
    // Con tres decimales de %: así dan los topes proyectados que calcula Acont.
    factor_compuesto: Math.round(factor * 1e5) / 1e5,
    acumulado: Math.round((factor - 1) * 10_000) / 100,
    periodo: `${a === b ? a : `${a} a ${b}`} ${hoy.getFullYear()}`,
    meses,
    consultado: r.consultado,
    ...(desactualizado ? { desactualizado } : {}),
  };
}

let memoria: { r: RespaldoIpc; vence: number; desactualizado: boolean } | null = null;
let sinDatosHasta = 0;
let enCurso: Promise<void> | null = null;

async function pedir(url: string, espera: number): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.timeout(espera) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} respondió ${res.status}`);
  return res;
}

/** El archivo del INDEC viene en latin1. */
const delIndec = async () => leerCsvIndec(new TextDecoder('latin1').decode(await (await pedir(URL_INDEC, 20_000)).arrayBuffer()));
const deLaApi = async () => leerSerie(await (await pedir(URL_IPC, 10_000)).json());

async function renovar(): Promise<void> {
  try {
    const meses = await delIndec().catch(async (e: Error) => {
      console.error('Archivo del INDEC, se usa la API:', e.message);
      const api = await deLaApi();
      // La API puede ir un mes atrás: no se pierde uno que ya se tenía.
      const previo = memoria?.r ?? (await leerRespaldoIpc());
      if (previo && previo.meses.at(-1)!.mes > api.at(-1)!.mes) throw new Error('la API todavía no tiene el último mes');
      return api;
    });
    const r = { consultado: new Date().toISOString(), meses };
    memoria = { r, vence: Date.now() + VIGENCIA, desactualizado: false };
    await guardarRespaldoIpc(r).catch((e: Error) => console.error('Respaldo del IPC:', e.message));
  } catch (e) {
    console.error('IPC del INDEC:', (e as Error).message);
    const r = memoria?.r ?? (await leerRespaldoIpc());
    if (r) memoria = { r, vence: Date.now() + REINTENTO, desactualizado: true };
    else sinDatosHasta = Date.now() + REINTENTO;
  }
}

/** El ajuste de hoy. Nunca falla: si no hay datos, `null`. */
export async function ajusteIpc(hoy = new Date()): Promise<AjusteIpc | null> {
  if (memoria ? Date.now() >= memoria.vence : Date.now() >= sinDatosHasta) {
    enCurso ??= renovar().finally(() => (enCurso = null));
    await enCurso;
  }
  return memoria ? ajusteDelSemestre(memoria.r, hoy, memoria.desactualizado) : null;
}
