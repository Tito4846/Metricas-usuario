import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirArcaFalsa, CLAVE, CUIT } from './arca-falsa';

/** La API contra el ARCA de mentira, con los datos en una carpeta temporal. */
const falsa = await abrirArcaFalsa();
Object.assign(process.env, { API_PORT: '4011', ARCA_LOGIN: falsa.login, ARCA_PORTAL: falsa.portal, DATA_DIR: await mkdtemp(join(tmpdir(), 'gestor-demo-')) });
console.log(`DEMO con datos inventados. CUIT ${CUIT}, clave «${CLAVE}».`);
await import('../src/main');
