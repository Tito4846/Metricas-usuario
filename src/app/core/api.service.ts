import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { EstadoGestor, RespuestaMetricas, SolicitudEntrar } from '@shared/gestor';
import type { CategoriasArca } from '@shared/models';
import { explicar } from './explicar';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  estado() {
    return this.http.get<EstadoGestor>('/api/estado');
  }
  entrar(s: SolicitudEntrar) {
    return this.http.post<EstadoGestor>('/api/entrar', s);
  }
  actualizar() {
    return this.http.post<EstadoGestor>('/api/actualizar', {});
  }
  cancelar() {
    return this.http.post<EstadoGestor>('/api/cancelar', {});
  }
  olvidar() {
    return this.http.delete<EstadoGestor>('/api/perfil');
  }
  metricas() {
    return this.http.get<RespuestaMetricas>('/api/metricas');
  }
  categoriasArca(forzar = false) {
    return this.http.get<CategoriasArca>(`/api/categorias-arca${forzar ? '?forzar=1' : ''}`);
  }
}

export function mensajeDeError(e: unknown): string {
  return explicar(e).detalle;
}
