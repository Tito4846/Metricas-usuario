import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EstadoGestor, RespuestaMetricas, SolicitudEntrar } from '@shared/gestor';
import { chromeInstalado } from '../src/sistema';
import { abrirArcaFalsa, CLAVE, CUIT } from './arca-falsa';

/** Todo el camino, con Chrome de verdad contra el ARCA de mentira. */
describe.skipIf(process.platform !== 'win32' || !chromeInstalado())('ingresar, leer y guardar', () => {
  let base = '';
  let datos = '';
  let cerrar = () => {};
  const pedir = async <T>(ruta: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(`${base}/api/${ruta}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: (await r.json()) as T };
  };
  const leerTodo = async (s: Partial<SolicitudEntrar>) => {
    expect((await pedir('entrar', 'POST', { cuit: CUIT, clave: CLAVE, guardar: false, ...s })).status).toBe(202);
    for (;;) {
      const { json } = await pedir<EstadoGestor>('estado');
      if (json.lectura.estado !== 'leyendo') return json;
      await new Promise((r) => setTimeout(r, 200));
    }
  };

  beforeAll(async () => {
    datos = await mkdtemp(join(tmpdir(), 'gestor-prueba-'));
    const falsa = await abrirArcaFalsa();
    Object.assign(process.env, { ARCA_LOGIN: falsa.login, ARCA_PORTAL: falsa.portal, DATA_DIR: datos });
    const { app } = await import('../src/api');
    const s = await new Promise<ReturnType<typeof app.listen>>((ok) => { const x = app.listen(0, '127.0.0.1', () => ok(x)); });
    base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    cerrar = () => { s.close(); falsa.cerrar(); };
  });
  afterAll(async () => {
    cerrar();
    await rm(datos, { recursive: true, force: true });
  });
  /** Las escalas de ARCA son públicas: no cuentan como datos de la persona. */
  const personales = async () => (await readdir(datos)).filter((n) => !n.startsWith('categorias_'));

  it('rechaza un CUIT inválido y los pedidos de otra página', async () => {
    expect((await pedir('entrar', 'POST', { cuit: '20111111113', clave: 'x', guardar: false })).status).toBe(400);
    expect((await pedir('estado', 'GET', undefined, { Origin: 'https://otra.example' })).status).toBe(403);
  });

  it('una clave mala no deja nada, aunque haya permiso', async () => {
    const e = await leerTodo({ clave: 'mala', guardar: true });
    expect(e.lectura).toMatchObject({ estado: 'error', error: expect.stringMatching(/rechazó la clave/) });
    expect(e.perfil).toBeNull();
    expect(existsSync(join(datos, 'perfil.json'))).toBe(false);
  }, 60_000);

  it('sin permiso muestra las métricas y no escribe nada en el disco', async () => {
    await pedir('perfil', 'DELETE');
    const e = await leerTodo({});
    expect(e.lectura).toMatchObject({ estado: 'lista', error: null });
    expect(e.lectura.pasos.filter((p) => p.startsWith('⚠ Pagos'))).toEqual([]);
    expect(e.perfil).toMatchObject({ cuit: CUIT, nombre: 'PRUEBA JUANA', categoria: 'C', actividad: 'Servicios', guardado: false });
    const { metricas: m } = (await pedir<RespuestaMetricas>('metricas')).json;
    // Dos vueltas de los seis montos.
    expect(m).toMatchObject({ facturado_12m: 13_600_000, categoria: 'C', estado_delegacion: 'activo', pagos_arca: { estado: 'ok', pendiente_pago: 45_000, periodos_adeudados: 1, debito_automatico: 'NO' } });
    expect(await personales()).toEqual([]);
  }, 90_000);

  it('con permiso guarda la clave cifrada, y borrar no deja nada', async () => {
    const e = await leerTodo({ guardar: true });
    expect(e.perfil?.guardado).toBe(true);
    const archivo = await readFile(join(datos, 'perfil.json'), 'utf-8');
    expect(archivo).toContain(CUIT);
    expect(archivo).not.toContain(CLAVE);
    // Al volver a abrir la app sigue todo, con la clave lista para actualizar.
    const { cargar, perfil } = await import('../src/datos/perfil');
    await cargar();
    expect(perfil()).toMatchObject({ cuit: CUIT, guardado: true, tieneClave: true });
    expect((await pedir<EstadoGestor>('perfil', 'DELETE')).json.perfil).toBeNull();
    expect(await personales()).toEqual([]);
  }, 90_000);
});
