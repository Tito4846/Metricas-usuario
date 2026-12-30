import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RespuestaEntrar, RespuestaLectura } from '@shared/gestor';
import { chromeInstalado } from '../src/sistema';
import { abrirArcaFalsa, CLAVE, CUIT } from './arca-falsa';

const SECRETO = 'secreto-de-prueba-de-mas-de-32-caracteres';

/** Todo el camino, con Chrome de verdad contra el ARCA de mentira. */
describe.skipIf(!chromeInstalado())('servidor', () => {
  let base = '';
  let datos = '';
  let ingresos = 0;
  let cerrar = () => {};
  let vencer = () => {};
  const pedir = async <T>(ruta: string, o: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}) => {
    const r = await fetch(`${base}/api/${ruta}`, {
      method: o.method ?? 'GET', headers: { 'Content-Type': 'application/json', ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), ...o.headers }, body: o.body ? JSON.stringify(o.body) : undefined,
    });
    return { status: r.status, json: (await r.json().catch(() => null)) as T, headers: r.headers };
  };
  const esperar = async (token: string) => {
    for (;;) {
      const { json } = await pedir<RespuestaLectura>('lectura', { token });
      if (json.lectura.estado !== 'leyendo') return json;
      await new Promise((r) => setTimeout(r, 600));
    }
  };
  const entrar = async (clave = CLAVE) => {
    const r = await pedir<RespuestaEntrar>('entrar', { method: 'POST', body: { cuit: CUIT, clave } });
    expect(r.status).toBe(202);
    return r.json.token;
  };

  beforeAll(async () => {
    datos = await mkdtemp(join(tmpdir(), 'gestor-prueba-'));
    const falsa = await abrirArcaFalsa(() => ingresos++);
    Object.assign(process.env, { ARCA_LOGIN: falsa.login, ARCA_PORTAL: falsa.portal, DATA_DIR: datos, JWT_SECRET: SECRETO });
    const { crearApp } = await import('../src/api');
    const s = await new Promise<ReturnType<ReturnType<typeof crearApp>['listen']>>((ok) => { const x = crearApp().listen(0, '127.0.0.1', () => ok(x)); });
    base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    vencer = falsa.vencer;
    cerrar = () => { s.closeAllConnections(); s.close(); falsa.cerrar(); };
  });
  afterAll(async () => {
    cerrar();
    await rm(datos, { recursive: true, force: true });
  });

  it('atiende a la app y no a otra página', async () => {
    expect((await pedir('salud')).status).toBe(200);
    expect((await pedir('lectura', { headers: { Origin: 'https://otra.example' } })).status).toBe(403);
    const previa = await pedir('entrar', { method: 'OPTIONS', headers: { Origin: 'https://localhost' } });
    expect([previa.status, previa.headers.get('access-control-allow-origin')]).toEqual([204, 'https://localhost']);
  });

  it('una clave mala no da métricas', async () => {
    const r = await esperar(await entrar('mala'));
    expect(r).toMatchObject({ lectura: { estado: 'error', motivo: 'clave', error: expect.stringMatching(/rechazó la clave/) }, resultado: null });
  }, 60_000);

  it('lee, y después actualiza solo con el token, sin volver a usar la clave ni guardar nada', async () => {
    ingresos = 0;
    const token = await entrar();
    // El token no dice de quién es.
    expect(JSON.stringify(jwt.decode(token))).not.toContain(CUIT);
    const r = await esperar(token);
    expect(r.lectura).toMatchObject({ estado: 'lista', error: null });
    expect(r.resultado?.perfil).toEqual({ cuit: CUIT, nombre: 'PRUEBA JUANA', categoria: 'C', actividad: 'Servicios' });
    expect(r.resultado?.metricas).toMatchObject({ facturado_12m: 13_600_000, categoria: 'C', estado_delegacion: 'activo', pagos_arca: { estado: 'ok', pendiente_pago: 45_000 } });
    expect(r.resultado?.tabla.length).toBeGreaterThan(5);

    expect((await pedir('actualizar', { method: 'POST', token, body: { nombre: 'PRUEBA JUANA', categoria: 'C' } })).status).toBe(202);
    const otra = await esperar(token);
    expect(otra.lectura).toMatchObject({ estado: 'lista', error: null });
    expect(otra.resultado?.metricas.facturado_12m).toBe(13_600_000);
    expect(ingresos).toBe(1);

    // ARCA cierra su sesión antes que venza el token: hay que ingresar de nuevo.
    vencer();
    expect((await pedir('actualizar', { method: 'POST', token })).status).toBe(202);
    expect(await esperar(token)).toMatchObject({ lectura: { estado: 'error', motivo: 'sesion' }, resultado: null });
    expect((await pedir('actualizar', { method: 'POST', token })).status).toBe(401);

    const archivos = await readdir(datos);
    expect(archivos.filter((n) => !n.startsWith('categorias_') && !/ipc/i.test(n))).toEqual([]);
    for (const a of archivos) expect(await readFile(join(datos, a), 'utf-8')).not.toMatch(new RegExp(`${CUIT}|${CLAVE}`));

    expect((await pedir('sesion', { method: 'DELETE', token })).status).toBe(200);
    expect((await pedir('lectura', { token })).status).toBe(401);
  }, 120_000);

  it('cancelar corta la lectura y borra la visita', async () => {
    const token = await entrar();
    expect((await pedir('sesion', { method: 'DELETE', token })).status).toBe(200);
    expect((await pedir('lectura', { token })).status).toBe(401);
  }, 60_000);

  it('rechaza tokens falsos, vencidos o sin firma, y la visita vencida se borra', async () => {
    const { abrirSesion, limpiarVencidas } = await import('../src/sesiones');
    const { sesion, token } = abrirSesion(CUIT);
    const con = (t?: string) => pedir('lectura', { token: t }).then((r) => r.status);
    const firmar = (secreto: string, o: jwt.SignOptions) => jwt.sign({}, secreto, { subject: sesion.id, issuer: 'gestor-metricas', ...o });
    expect(await con(token)).toBe(200);
    expect(await con()).toBe(401);
    expect(await con(firmar('otro-secreto-de-mas-de-32-caracteres!!', { expiresIn: 60 }))).toBe(401);
    expect(await con(firmar(SECRETO, { expiresIn: -1 }))).toBe(401);
    expect(await con(firmar('', { algorithm: 'none' }))).toBe(401);
    limpiarVencidas(sesion.vence);
    expect(await con(token)).toBe(401);
  });

  // Al final: deja la IP frenada.
  it('frena los intentos repetidos', async () => {
    const estados: number[] = [];
    for (let i = 0; i < 12; i++) estados.push((await pedir('entrar', { method: 'POST', body: { cuit: '20111111113', clave: 'x' } })).status);
    expect(estados[0]).toBe(400);
    expect(estados.at(-1)).toBe(429);
  });
});
