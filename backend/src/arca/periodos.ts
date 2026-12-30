import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getDocumentProxy } from 'unpdf';
import { DATA_DIR } from '../config';
import { isoDia, type Comprobante } from './fiscal';

/**
 * El período facturado de cada comprobante emitido. El CSV de Mis Comprobantes no lo trae
 * («Número Desde / Hasta» son números de comprobante): sale del PDF de «Comprobantes en línea».
 * Una factura no cambia, así que cada PDF se baja una sola vez y el resultado queda guardado.
 */

/** Las fechas del período, o null si el PDF se leyó y no tiene (venta de productos). */
export type Periodo = [desde: string, hasta: string] | null;
export type Periodos = Record<string, Periodo>;

/** «11-3-205»: tipo, punto de venta y número. */
export const claveDe = (c: Pick<Comprobante, 'tipo' | 'puntoVenta' | 'numero'>) => `${c.tipo}-${c.puntoVenta}-${c.numero}`;

const ruta = (cuit: string) => join(DATA_DIR, 'periodos', `${cuit}.json`);

export async function leerGuardados(cuit: string): Promise<Periodos> {
  return JSON.parse(await readFile(ruta(cuit), 'utf-8').catch(() => '{}')) as Periodos;
}

export async function guardar(cuit: string, periodos: Periodos): Promise<void> {
  await mkdir(join(DATA_DIR, 'periodos'), { recursive: true });
  await writeFile(ruta(cuit), JSON.stringify(periodos), 'utf-8');
}

/** Los que no están en `periodos` quedan sin período conocido. */
export function ponerPeriodos(lista: Comprobante[], periodos: Periodos): Comprobante[] {
  const fecha = (iso: string) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  return lista.map((c) => {
    const p = periodos[claveDe(c)];
    return c.periodo !== undefined || p === undefined ? c : { ...c, periodo: p && { desde: fecha(p[0]), hasta: fecha(p[1]) } };
  });
}

/** El texto de la primera hoja, renglón por renglón y de izquierda a derecha, como se ve. */
export async function textoPdf(pdf: Uint8Array): Promise<string> {
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  try {
    const { items } = await (await doc.getPage(1)).getTextContent();
    const palabras = items.flatMap((i) => ('str' in i && i.str.trim() ? [{ t: i.str.trim(), x: i.transform[4] as number, y: i.transform[5] as number }] : []));
    const renglones: (typeof palabras)[] = [];
    for (const p of palabras.sort((a, b) => b.y - a.y)) {
      const r = renglones.at(-1);
      if (r && Math.abs(r[0].y - p.y) < 4) r.push(p);
      else renglones.push([p]);
    }
    return renglones.map((r) => r.sort((a, b) => a.x - b.x).map((p) => p.t).join(' ')).join('\n');
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** Falla si el PDF es de otro comprobante, o si tiene período y no se entiende. */
export function periodoDelTexto(texto: string, cuit: string, numero: number): Periodo {
  if (!texto.replace(/(\d{2})-(\d{8})-(\d)/g, '$1$2$3').includes(cuit)) throw new Error('el PDF no es de este CUIT');
  if (!new RegExp(`(?<!\\d)${String(numero).padStart(8, '0')}(?!\\d)`).test(texto)) throw new Error('el PDF es de otro comprobante');
  if (!/per[ií]odo\s+facturado/i.test(texto)) return null;
  const m = /per[ií]odo\s+facturado\s+desde\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})\s+hasta\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(texto);
  const desde = m && new Date(+m[3], +m[2] - 1, +m[1]);
  const hasta = m && new Date(+m[6], +m[5] - 1, +m[4]);
  if (!desde || !hasta || desde > hasta) throw new Error('no se entendió el período facturado del PDF');
  return [isoDia(desde), isoDia(hasta)];
}
