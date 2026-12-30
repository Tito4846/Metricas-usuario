import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cerrarSobre, claveDe, codigoNuevo, codigoValido, limpiarCodigo, PARA_PEDIDO, pedirPorCanal, VIGENCIA_MS } from '@shared/canal';
import { crearCanal } from '../src/canal';

const escuchar = (a: express.Express) => new Promise<{ dir: string; cerrar: () => void }>((ok) => {
  const s = a.listen(0, '127.0.0.1', () => ok({ dir: `127.0.0.1:${(s.address() as AddressInfo).port}`, cerrar: () => { s.closeAllConnections(); s.close(); } }));
});

describe('canal con el celular', () => {
  const codigo = codigoNuevo();
  let clave: CryptoKey;
  let api: Awaited<ReturnType<typeof escuchar>>;
  let canal: typeof api;
  let pedidos = 0;

  beforeAll(async () => {
    clave = await claveDe(codigo);
    const a = express();
    a.use(express.json());
    a.use((q, r) => { pedidos++; r.status(q.path === '/api/mal' ? 400 : 200).json({ metodo: q.method, ruta: q.url, cuerpo: q.body ?? null }); });
    api = await escuchar(a);
    canal = await escuchar(crearCanal(clave, `http://${api.dir}`));
  });
  afterAll(() => { api.cerrar(); canal.cerrar(); });
  const crudo = (cuerpo: string) => fetch(`http://${canal.dir}/canal`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpo });

  it('el código se puede escribir en minúsculas y con espacios', async () => {
    expect(codigoValido(codigo)).toBe(true);
    const escrito = await claveDe(` ${limpiarCodigo(codigo).toLowerCase().replace(/(.{4})/g, '$1 ')}`);
    expect((await pedirPorCanal(canal.dir, escrito, { metodo: 'GET', ruta: '/api/estado' })).estado).toBe(200);
  });

  it('pasa el pedido y la respuesta, y en la red no se ve la clave fiscal', async () => {
    const red = vi.spyOn(globalThis, 'fetch');
    const r = await pedirPorCanal(canal.dir, clave, { metodo: 'POST', ruta: '/api/entrar', cuerpo: { clave: 'secreta-ñ' } });
    const enviado = red.mock.calls.filter(([u]) => String(u).includes(canal.dir)).map(([, o]) => String(o?.body)).join();
    red.mockRestore();
    expect(r).toEqual({ estado: 200, cuerpo: { metodo: 'POST', ruta: '/api/entrar', cuerpo: { clave: 'secreta-ñ' } } });
    expect(enviado).toContain('"datos"');
    expect(enviado).not.toMatch(/secreta|entrar/);
    expect((await pedirPorCanal(canal.dir, clave, { metodo: 'GET', ruta: '/api/mal' })).estado).toBe(400);
  });

  it('sin el código, repetido, viejo o a otro lado, no llega a la API', async () => {
    const pedido = { id: 'a', hora: Date.now(), metodo: 'GET', ruta: '/api/estado' };
    const bueno = JSON.stringify(await cerrarSobre(clave, PARA_PEDIDO, pedido));
    expect((await crudo(bueno)).status).toBe(200);
    const antes = pedidos;
    expect((await crudo(bueno)).status).toBe(409);
    expect((await crudo(JSON.stringify(await cerrarSobre(clave, PARA_PEDIDO, { ...pedido, id: 'b', hora: Date.now() - VIGENCIA_MS - 1000 })))).status).toBe(409);
    expect((await pedirPorCanal(canal.dir, await claveDe(codigoNuevo()), { metodo: 'GET', ruta: '/api/estado' })).estado).toBe(403);
    expect((await crudo('{}')).status).toBe(403);
    expect((await crudo('no es json')).status).toBe(400);
    for (const ruta of ['http://example.com/api/x', '//example.com/api/x', '/api/../otra', '/otra']) expect((await pedirPorCanal(canal.dir, clave, { metodo: 'GET', ruta })).estado).toBe(404);
    expect((await fetch(`http://${canal.dir}/api/estado`)).status).toBe(404);
    expect(pedidos).toBe(antes);
  });
});
