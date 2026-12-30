import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { from } from 'rxjs';
import { claveDe, pedirPorCanal } from '@shared/canal';

const LUGAR = 'conexion';

/** Con qué PC habla la app del celular. En la PC no hace falta: la API está al lado. */
@Injectable({ providedIn: 'root' })
export class ConexionService {
  readonly enCelular = Capacitor.isNativePlatform();
  readonly pc = signal<{ direccion: string; codigo: string } | null>(JSON.parse(localStorage.getItem(LUGAR) ?? 'null'));
  private clave: Promise<CryptoKey> | null = null;

  vincular(direccion: string, codigo: string) {
    this.clave = null;
    this.pc.set({ direccion, codigo });
    localStorage.setItem(LUGAR, JSON.stringify(this.pc()));
  }

  async pedir(metodo: string, ruta: string, cuerpo: unknown) {
    const pc = this.pc();
    if (!pc) throw new Error('Falta vincular la app con la PC.');
    this.clave ??= claveDe(pc.codigo);
    return pedirPorCanal(pc.direccion, await this.clave, { metodo, ruta, cuerpo });
  }
}

/** En el celular, los pedidos a la API van por el canal cifrado. */
export const porCanal: HttpInterceptorFn = (req, sigue) => {
  const conexion = inject(ConexionService);
  if (!conexion.enCelular || !req.url.startsWith('/api/')) return sigue(req);
  const url = req.urlWithParams;
  return from(
    conexion.pedir(req.method, url, req.body).then(
      (r) => {
        if (r.estado >= 400) throw new HttpErrorResponse({ status: r.estado, error: r.cuerpo, url });
        return new HttpResponse({ status: r.estado, body: r.cuerpo, url });
      },
      (error) => { throw new HttpErrorResponse({ status: 0, error, url }); },
    ),
  );
};
