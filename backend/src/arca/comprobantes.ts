import { inflateRawSync } from 'node:zlib';
import type { Comprobante } from './fiscal';

/**
 * Lee el CSV que exporta «Mis Comprobantes» (Emitidos o Recibidos, suelto o
 * dentro de un .zip). Usa las columnas de abajo y no mira las demás. Se buscan por su título y no por su posición. Si algo no
 * se entiende, falla: un importe mal leído sería peor que no tener el dato.
 */

const cambio = (que: string) => new Error(`El archivo de Mis Comprobantes cambió: ${que}.`);

/** El contenido del primer .csv de un .zip. */
function csvDelZip(zip: Buffer): Buffer {
  const fin = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (fin < 0) throw cambio('el .zip está dañado');
  let p = zip.readUInt32LE(fin + 16);
  for (let n = zip.readUInt16LE(fin + 10); n > 0; n--) {
    const metodo = zip.readUInt16LE(p + 10);
    const tam = zip.readUInt32LE(p + 20);
    const largoNombre = zip.readUInt16LE(p + 28);
    const nombre = zip.toString('utf-8', p + 46, p + 46 + largoNombre);
    const local = zip.readUInt32LE(p + 42);
    if (/\.csv$/i.test(nombre)) {
      const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const datos = zip.subarray(inicio, inicio + tam);
      if (metodo === 0) return datos;
      if (metodo === 8) return inflateRawSync(datos, { maxOutputLength: 200 * 1024 * 1024 });
      throw cambio('el .zip usa una compresión desconocida');
    }
    p += 46 + largoNombre + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  throw cambio('el .zip no trae un .csv');
}

function filasCsv(texto: string): string[][] {
  const linea1 = texto.slice(0, texto.indexOf('\n') >>> 0);
  const sep = linea1.split(';').length >= linea1.split(',').length ? ';' : ',';
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c !== '"') campo += c;
      else if (texto[i + 1] === '"') { campo += '"'; i++; }
      else comillas = false;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; }
    else if (c !== '\r') campo += c;
  }
  if (campo || fila.length) filas.push([...fila, campo]);
  return filas.filter((f) => f.some((x) => x.trim()));
}

/** «1.234,56», «1234.56» y «1234,56» → 1234.56. */
export function numero(v: string): number {
  let t = v.trim().replace(/[$\s]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (t.split('.').length > 2) t = t.replace(/\./g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) throw cambio(`no se entiende el importe «${v}»`);
  return Number(t);
}

function fecha(v: string): Date {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  const ar = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v.trim());
  if (!iso && !ar) throw cambio(`no se entiende la fecha «${v}»`);
  return iso ? new Date(+iso[1], +iso[2] - 1, +iso[3]) : new Date(+ar![3], +ar![2] - 1, +ar![1]);
}

/** El período del servicio. Vacío, incompleto o al revés: no hay período. */
function periodo(desde = '', hasta = ''): { desde: Date; hasta: Date } | null {
  const leer = (v: string) => {
    try { return fecha(v); } catch { return null; }
  };
  const [d, h] = [leer(desde), leer(hasta)];
  return d && h && d <= h ? { desde: d, hasta: h } : null;
}

const llano = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.\s]+/g, ' ').trim();

export function leerComprobantes(archivo: Buffer): Comprobante[] {
  const datos = archivo.subarray(0, 2).toString('latin1') === 'PK' ? csvDelZip(archivo) : archivo;
  const utf8 = datos.toString('utf-8');
  const filas = filasCsv((utf8.includes('�') ? datos.toString('latin1') : utf8).replace(/^﻿/, ''));
  const iCab = filas.findIndex((f) => f.some((x) => /^fecha/.test(llano(x))) && f.some((x) => /^(imp|importe) total$/.test(llano(x))));
  if (iCab < 0) throw cambio('no se encontraron las columnas «Fecha» e «Imp. Total»');
  const cab = filas[iCab].map(llano);
  const col = (re: RegExp, nombre: string) => {
    const i = cab.findIndex((x) => re.test(x));
    if (i < 0) throw cambio(`falta la columna «${nombre}»`);
    return i;
  };
  const c = {
    fecha: col(/^fecha( de emision)?$/, 'Fecha de Emisión'),
    tipo: col(/^tipo( de comprobante)?$/, 'Tipo de Comprobante'),
    cambio: col(/^tipo (de )?cambio$/, 'Tipo Cambio'),
    total: col(/^(imp|importe) total$/, 'Imp. Total'),
    // Puede faltar: entonces decide el tipo de cambio, que en pesos es 1.
    moneda: cab.findIndex((x) => /^moneda/.test(x)),
    contraparte: cab.findIndex((x) => /^denominacion (receptor|emisor)$/.test(x)),
    puntoVenta: cab.findIndex((x) => /^punto de venta$/.test(x)),
    numero: cab.findIndex((x) => /^numero desde$/.test(x)),
    // Hoy ARCA no las incluye; si aparecen, se usan. Ojo: «Número Desde» y «Número Hasta» son otra cosa.
    desde: cab.findIndex((x) => /^(fecha|periodo)( de| del)?( servicio| facturado)? desde$/.test(x)),
    hasta: cab.findIndex((x) => /^(fecha|periodo)( de| del)?( servicio| facturado)? hasta$/.test(x)),
  };
  return filas.slice(iCab + 1).map((f) => {
    const tipo = /^\s*(\d+)/.exec(f[c.tipo] ?? '');
    if (!tipo) throw cambio(`no se entiende el tipo de comprobante «${f[c.tipo] ?? ''}»`);
    // Si el importe ya está en pesos, no se convierte aunque la fila traiga un tipo de cambio.
    const enPesos = /^(\$|pes|ars|pesos?)$/i.test((f[c.moneda] ?? '').trim());
    const tc = enPesos ? '' : (f[c.cambio] ?? '').trim();
    const entero = (i: number) => (/^\s*\d+\s*$/.test(f[i] ?? '') ? Number(f[i]) : undefined);
    const [puntoVenta, numero_] = [entero(c.puntoVenta), entero(c.numero)];
    return { fecha: fecha(f[c.fecha] ?? ''), tipo: Number(tipo[1]), tipoCambio: (tc && numero(tc)) || 1, total: numero(f[c.total] ?? ''), 
      ...(f[c.contraparte]?.trim() && { contraparte: f[c.contraparte].trim() }),
      ...(puntoVenta != null && numero_ != null && { puntoVenta, numero: numero_ }),
      ...(c.desde >= 0 && c.hasta >= 0 && { periodo: periodo(f[c.desde], f[c.hasta]) }),
    };
  });
}
