import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { claveDe, codigoNuevo, PUERTO_CELULAR } from '@shared/canal';
import { cifrar, descifrar } from './arca/cifrado';
import { crearCanal } from './canal';
import { DATA_DIR, PUERTO } from './config';

/** `npm run celular`: deja que la app del celular use el lector de ARCA de esta PC, a distancia. Con «nuevo», cambia el código. */

const RUTA = join(DATA_DIR, 'celular.json');
const API = `http://127.0.0.1:${PUERTO}`;

async function codigo(): Promise<string> {
  if (!process.argv.includes('nuevo')) {
    const guardado = await readFile(RUTA, 'utf-8').then((t) => descifrar((JSON.parse(t) as { codigo: string }).codigo)).catch(() => null);
    if (guardado) return guardado;
  }
  const c = codigoNuevo();
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(RUTA, JSON.stringify({ codigo: await cifrar(c) }), 'utf-8');
  return c;
}

const c = await codigo();
if (!(await fetch(`${API}/api/estado`).then((r) => r.ok, () => false))) await import('./main');

const direcciones = Object.entries(networkInterfaces())
  .flatMap(([red, lista]) => (lista ?? []).filter((d) => d.family === 'IPv4' && !d.internal).map((d) => ({ red, ip: d.address })))
  .filter((d) => !d.ip.startsWith('169.254.'));

crearCanal(await claveDe(c), API).listen(PUERTO_CELULAR, '0.0.0.0', (error?: Error) => {
  if (error) throw error;
  console.log('\nEn la app del celular poné:\n');
  for (const d of direcciones) console.log(`  Dirección   ${d.ip}   (${d.red})`);
  console.log(`  Código      ${c}\n`);
  console.log('Con el celular en el mismo Wi-Fi, usá la dirección de esa red. No le pases el código a nadie. Dejá esta ventana abierta.');
});
