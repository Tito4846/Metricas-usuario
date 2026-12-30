/**
 * El canal entre el celular y la PC. Todo viaja cifrado (AES-256-GCM) con una clave que sale del
 * código de vinculación: quien mire la red no ve nada, y quien no tenga el código no puede pedir nada.
 */

export const PUERTO_CELULAR = 4012;
/** Un pedido más viejo que esto se descarta: puede ser uno copiado de la red. */
export const VIGENCIA_MS = 5 * 60_000;

export interface Pedido {
  id: string;
  hora: number;
  metodo: string;
  ruta: string;
  cuerpo?: unknown;
}
export interface Respuesta {
  estado: number;
  cuerpo: unknown;
}
export interface Sobre {
  iv: string;
  datos: string;
}

/** Sin 0/O ni 1/I/L: se copia a mano. */
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LARGO = 16;

export function codigoNuevo(): string {
  let c = '';
  while (c.length < LARGO) {
    // Se descarta el resto que no reparte parejo.
    for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && c.length < LARGO) c += LETRAS[b % LETRAS.length];
  }
  return mostrarCodigo(c);
}
export const limpiarCodigo = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const mostrarCodigo = (c: string) => limpiarCodigo(c).replace(/(.{4})(?=.)/g, '$1-');
export const codigoValido = (c: string) => limpiarCodigo(c).length === LARGO && [...limpiarCodigo(c)].every((l) => LETRAS.includes(l));

const texto = new TextEncoder();
const aBase64 = (b: Uint8Array) => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};
const deBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Lenta a propósito: hace inviable adivinar el código probando. Se calcula una vez por apertura. */
export async function claveDe(codigo: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', texto.encode(limpiarCodigo(codigo)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: texto.encode('gestor-metricas/celular/1'), iterations: 600_000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** `para` ata el sobre a su uso: un pedido no sirve de respuesta, ni una respuesta para otro pedido. */
export async function cerrarSobre(clave: CryptoKey, para: string, contenido: unknown): Promise<Sobre> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: texto.encode(para) }, clave, texto.encode(JSON.stringify(contenido)));
  return { iv: aBase64(iv), datos: aBase64(new Uint8Array(datos)) };
}
/** Falla si la clave es otra o si alguien tocó el contenido. */
export async function abrirSobre<T>(clave: CryptoKey, para: string, s: Sobre): Promise<T> {
  const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(s.iv), additionalData: texto.encode(para) }, clave, deBase64(s.datos));
  return JSON.parse(new TextDecoder().decode(claro)) as T;
}

export const PARA_PEDIDO = 'pedido';
export const paraRespuesta = (id: string) => `respuesta:${id}`;

/** El lado del celular: manda un pedido a la PC y devuelve lo que respondió. */
export async function pedirPorCanal(direccion: string, clave: CryptoKey, p: Pick<Pedido, 'metodo' | 'ruta' | 'cuerpo'>, espera = 25_000): Promise<Respuesta> {
  const pedido: Pedido = { ...p, id: crypto.randomUUID(), hora: Date.now() };
  const url = `http://${direccion}${/:\d+$/.test(direccion) ? '' : `:${PUERTO_CELULAR}`}/canal`;
  const sobre = JSON.stringify(await cerrarSobre(clave, PARA_PEDIDO, pedido));
  let reloj: ReturnType<typeof setTimeout> | undefined;
  try {
    const r = await Promise.race([
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: sobre }),
      new Promise<never>((_, mal) => { reloj = setTimeout(() => mal(new Error('La PC no responde.')), espera); }),
    ]);
    const j = (await r.json()) as Sobre & { error?: string };
    if (!r.ok) return { estado: r.status, cuerpo: { error: j.error } };
    return await abrirSobre<Respuesta>(clave, paraRespuesta(pedido.id), j);
  } finally {
    clearTimeout(reloj);
  }
}
