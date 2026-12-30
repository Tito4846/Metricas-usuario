import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { EstadoLectura, Resultado } from '@shared/gestor';
import { App } from './app';
import { cofre, type Guardado } from './core/cofre';
import { SesionStore } from './core/sesion.store';

const CUIT = '20111111112';
const leyendo: EstadoLectura = { estado: 'leyendo', pasos: ['Abriendo Chrome...'], error: null };
const lista: EstadoLectura = { estado: 'lista', pasos: [], error: null };
const rechazada: EstadoLectura = { estado: 'error', pasos: [], error: 'ARCA rechazó la clave fiscal.', motivo: 'clave' };
const resultado = {
  perfil: { cuit: CUIT, nombre: 'PRUEBA JUANA', categoria: 'C' },
  metricas: { cuit: CUIT, nombre: 'PRUEBA JUANA', estado_delegacion: 'activo', ultima_actualizacion: new Date().toISOString(), facturado_12m: null, series: null, comprobantes: [] },
  ipc: null, tabla: [], periodos: { '11-1-5': null },
} as unknown as Resultado;

describe('App en el celular', () => {
  /** Lo que hay en el «Keystore». */
  let guardado: Guardado | null;

  beforeEach(() => {
    guardado = null;
    cofre.disponible = true;
    cofre.leer = async () => guardado;
    cofre.guardar = async (g) => { guardado = structuredClone(g); };
    cofre.borrar = async () => { guardado = null; };
    // jsdom no trae las ventanas.
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  async function abrir() {
    TestBed.configureTestingModule({ imports: [App], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const f = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    const el = f.nativeElement as HTMLElement;
    const calma = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
      f.detectChanges();
    };
    await calma();
    const boton = async (t: string) => {
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === t)!.click();
      await calma();
    };
    const ingresar = async (cuit: string, clave: string) => {
      for (const [n, v] of [['cuit', cuit], ['clave-fiscal', clave]]) {
        const i = el.querySelector<HTMLInputElement>(`input[name="${n}"]`)!;
        i.value = v;
        i.dispatchEvent(new Event('input'));
      }
      el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await calma();
    };
    /** La próxima consulta de cómo va la lectura. */
    const consulta = async (l: EstadoLectura, r: Resultado | null) => {
      const q = await vi.waitFor(() => http.expectOne('/api/lectura'), { timeout: 3000 });
      q.flush({ lectura: l, resultado: r });
      await calma();
      return q.request;
    };
    const permiso = () => [...el.querySelectorAll('dialog')].find((d) => /Guardamos/.test(d.textContent ?? ''));
    return { el, http, calma, boton, ingresar, consulta, permiso, sesion: TestBed.inject(SesionStore) };
  }

  it('pide permiso antes de mandar nada, y guarda recién cuando ARCA acepta la clave', async () => {
    const { el, http, calma, boton, ingresar, consulta, permiso } = await abrir();
    await ingresar('20-11111111-3', 'x');
    expect(permiso()!.open).toBe(false);
    await ingresar('20-11111111-2', 'x');
    expect(permiso()!.open).toBe(true);
    http.expectNone('/api/entrar');
    await boton('Sí, guardar');
    const q = http.expectOne('/api/entrar');
    expect(q.request.body).toMatchObject({ cuit: CUIT, clave: 'x' });
    q.flush({ token: 'T', lectura: leyendo, resultado: null });
    await calma();
    expect(guardado).toBeNull();
    expect((await consulta(lista, resultado)).headers.get('Authorization')).toBe('Bearer T');
    expect(guardado).toMatchObject({ clave: 'x', perfil: { cuit: CUIT } });
    expect(el.textContent).toContain('PRUEBA JUANA');
  });

  it('sin permiso, o con la clave rechazada, no guarda nada', async () => {
    const { el, http, calma, boton, ingresar, consulta } = await abrir();
    await ingresar(CUIT, 'mala');
    await boton('Sí, guardar');
    http.expectOne('/api/entrar').flush({ token: 'T', lectura: leyendo, resultado: null });
    await calma();
    await consulta(rechazada, null);
    expect(guardado).toBeNull();
    expect(el.textContent).toContain('ARCA rechazó la clave fiscal.');
    await ingresar(CUIT, 'x');
    await boton('No guardar');
    http.expectOne('/api/entrar').flush({ token: 'T', lectura: leyendo, resultado: null });
    await calma();
    await consulta(lista, resultado);
    expect(el.textContent).toContain('PRUEBA JUANA');
    expect(guardado).toBeNull();
  }, 10_000);

  it('al volver a abrir muestra lo guardado sin conectarse, y actualiza con el token o, si venció, con la clave guardada', async () => {
    guardado = { ...resultado, clave: 'x' };
    const { el, http, calma, consulta, sesion } = await abrir();
    expect(el.textContent).toContain('PRUEBA JUANA');
    http.verify();
    // Recién abierta no hay token: usa la clave del Keystore, y manda los períodos ya leídos.
    void sesion.actualizar();
    await calma();
    const q = http.expectOne('/api/entrar');
    expect(q.request.body).toMatchObject({ clave: 'x', periodos: { '11-1-5': null } });
    q.flush({ token: 'T', lectura: leyendo, resultado: null });
    await calma();
    await consulta(lista, resultado);
    // Con el token vigente la clave no viaja.
    void sesion.actualizar();
    await calma();
    const a = http.expectOne('/api/actualizar');
    expect(JSON.stringify(a.request.body)).not.toContain('clave');
    a.flush({ error: 'La sesión venció' }, { status: 401, statusText: 'x' });
    await calma();
    // Venció, y ARCA ya no acepta la guardada: se borra solo la clave y se pide.
    http.expectOne('/api/entrar').flush({ token: 'U', lectura: leyendo, resultado: null });
    await calma();
    await consulta(rechazada, null);
    expect(guardado).toMatchObject({ clave: null, perfil: { cuit: CUIT } });
    expect(el.textContent).toContain('Volvé a ingresar tu clave');
    expect(el.textContent).toContain('PRUEBA JUANA');
  }, 10_000);

  it('«Borrar mis datos» no deja nada', async () => {
    guardado = { ...resultado, clave: 'x' };
    const { el, boton } = await abrir();
    await boton('Borrar mis datos');
    await boton('Borrar');
    expect(guardado).toBeNull();
    expect(el.textContent).not.toContain('PRUEBA JUANA');
    expect(el.textContent).toContain('Ingresá con tu clave fiscal');
  });
});
