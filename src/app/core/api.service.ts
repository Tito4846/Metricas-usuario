import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import type { Conocido, RespuestaEntrar, RespuestaLectura, SolicitudEntrar } from '@shared/gestor';
import type { CategoriasArca } from '@shared/models';
import { explicar } from './explicar';
import { SERVIDOR } from './servidor';

const EN_CELULAR = Capacitor.isNativePlatform();
const API = `${EN_CELULAR ? SERVIDOR : ''}/api`;

/** Falta indicar el servidor, o no es HTTPS: por ahí pasa la clave fiscal, así que no se usa. */
export const SIN_SERVIDOR = EN_CELULAR && !SERVIDOR.startsWith('https://');

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  /** Solo en la memoria: al cerrar la app se pierde. */
  private token = '';

  private get con() {
    return { headers: this.token ? { Authorization: `Bearer ${this.token}` } : undefined };
  }
  get conToken() {
    return !!this.token;
  }
  usarToken(t: string) {
    this.token = t;
  }

  entrar(s: SolicitudEntrar) {
    return this.http.post<RespuestaEntrar>(`${API}/entrar`, s);
  }
  lectura() {
    return this.http.get<RespuestaLectura>(`${API}/lectura`, this.con);
  }
  actualizar(c: Conocido) {
    return this.http.post<RespuestaLectura>(`${API}/actualizar`, c, this.con);
  }
  salir() {
    return this.http.delete<unknown>(`${API}/sesion`, this.con);
  }
  categoriasArca(forzar = false) {
    return this.http.get<CategoriasArca>(`${API}/categorias-arca${forzar ? '?forzar=1' : ''}`, this.con);
  }
}

export function mensajeDeError(e: unknown): string {
  return explicar(e).detalle;
}
