import { join, resolve } from 'node:path';

const RAIZ_BACKEND = resolve(import.meta.dirname, '..');

/** Puerto de la API. Reportes Monotributo usa el 4000: así se pueden tener abiertas las dos. */
export const PUERTO = Number(process.env['API_PORT'] || 4010);

/** Donde quedan los datos guardados. No se sube a git. */
export const DATA_DIR = resolve(process.env['DATA_DIR'] || join(RAIZ_BACKEND, 'data'));
