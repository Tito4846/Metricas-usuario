import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';

/**
 * `npm run servidor`: esta PC como servidor de la app del celular, en el mismo Wi-Fi. Con las reglas de
 * producción (solo HTTPS) y el certificado que `npm run apk` puso adentro de la app.
 */
Object.assign(process.env, { NODE_ENV: 'production', PROXIES: '0', JWT_SECRET: process.env['JWT_SECRET'] || randomBytes(48).toString('base64url') });
const { DATA_DIR } = await import('./config');
const { crearApp } = await import('./api');

const certificado = await readFile(join(DATA_DIR, 'servidor.json'), 'utf-8').then((t) => JSON.parse(t) as { url: string; cert: string; key: string }).catch(() => null);
if (!certificado) {
  console.error('Todavía no hay certificado: ejecutá primero «npm run apk».');
  process.exit(1);
}
const { url, cert, key } = certificado;
await mkdir(DATA_DIR, { recursive: true });
createServer({ cert, key, minVersion: 'TLSv1.2' }, crearApp())
  .on('error', (e) => {
    throw e;
  })
  .listen(Number(new URL(url).port), '0.0.0.0', () => console.log(`Servidor abierto en ${url}. Dejá esta ventana abierta mientras uses la app.`));
