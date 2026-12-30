import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';

/** En producción se exige HTTPS y el secreto de los tokens; en la PC, solo se atiende a la propia PC. */
export const PRODUCCION = process.env['NODE_ENV'] === 'production';

/** Los servicios de hosting lo indican en PORT. */
export const PUERTO = Number(process.env['PORT'] || 4010);
export const HOST = PRODUCCION ? '0.0.0.0' : '127.0.0.1';

/** Cuántos intermediarios (balanceador, Caddy…) hay adelante: de ahí salen la IP de quien pide y si vino por HTTPS. */
export const PROXIES = Number(process.env['PROXIES'] ?? (PRODUCCION ? 1 : 0));

/** Firma los tokens. En la PC se inventa uno en cada arranque. */
export const JWT_SECRET = process.env['JWT_SECRET'] || (PRODUCCION ? '' : randomBytes(32).toString('hex'));
if (JWT_SECRET.length < 32) throw new Error('Falta JWT_SECRET, o es corto: poné al menos 32 caracteres al azar.');

export const TOKEN_MINUTOS = 30;

/** Cada lectura abre un Chrome (unos 500 MB). */
export const MAX_LECTURAS = Number(process.env['MAX_LECTURAS'] || 2);

/** Solo tablas públicas de ARCA e INDEC. De las personas no se guarda nada en el disco. */
export const DATA_DIR = resolve(process.env['DATA_DIR'] || join(import.meta.dirname, '..', 'data'));
