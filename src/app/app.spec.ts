import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { EstadoGestor } from '@shared/gestor';
import { App } from './app';

describe('App', () => {
  const estado: EstadoGestor = { chrome: true, puedeGuardar: true, perfil: null, lectura: { estado: 'inactiva', pasos: [], error: null } };

  async function abrir() {
    // jsdom no trae las ventanas.
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    TestBed.configureTestingModule({ imports: [App], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const f = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    f.detectChanges();
    http.expectOne('/api/estado').flush(estado);
    await f.whenStable();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const escribir = (nombre: string, v: string) => {
      const i = el.querySelector<HTMLInputElement>(`input[name="${nombre}"]`)!;
      i.value = v;
      i.dispatchEvent(new Event('input'));
    };
    const enviar = async () => {
      el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await f.whenStable();
      f.detectChanges();
    };
    const permiso = () => [...el.querySelectorAll('dialog')].find((d) => /Guardamos/.test(d.textContent ?? ''))!;
    return { el, http, escribir, enviar, permiso };
  }

  it('sin nadie adentro, pide la clave fiscal', async () => {
    const { el } = await abrir();
    expect(el.querySelector('h1')?.textContent).toContain('Gestor de Métricas');
    expect(el.textContent).toContain('Ingresá con tu clave fiscal');
  });

  it('pide permiso antes de mandar nada, y manda lo que se eligió', async () => {
    const { http, escribir, enviar, permiso } = await abrir();
    escribir('cuit', '20-11111111-3');
    escribir('clave-fiscal', 'x');
    await enviar();
    expect(permiso().open).toBe(false);
    escribir('cuit', '20-11111111-2');
    await enviar();
    expect(permiso().open).toBe(true);
    http.expectNone('/api/entrar');
    [...permiso().querySelectorAll('button')].find((b) => b.textContent === 'No guardar')!.click();
    expect(http.expectOne('/api/entrar').request.body).toEqual({ cuit: '20111111112', clave: 'x', guardar: false });
  });
});
