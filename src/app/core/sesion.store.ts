import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import type { EstadoGestor } from '@shared/gestor';
import type { AjusteIpc, CategoriaArca, MetricasCliente } from '@shared/models';
import { ApiService } from './api.service';
import { ConexionService } from './conexion.service';
import { AvisosService } from './avisos.service';

const CADA = 1500;

/** Quién está usando la app, sus métricas y cómo va la lectura de ARCA. */
@Injectable({ providedIn: 'root' })
export class SesionStore {
  private readonly api = inject(ApiService);
  private readonly avisos = inject(AvisosService);
  private readonly enCelular = inject(ConexionService).enCelular;

  /** null: todavía no respondió el backend. */
  readonly estado = signal<EstadoGestor | null>(null);
  /** Por qué no se llega al backend; vacío si se llega. */
  readonly sinConexion = signal('');
  readonly metricas = signal<MetricasCliente | null>(null);
  readonly ipc = signal<AjusteIpc | null>(null);
  /** Montos vigentes de ARCA; vacía si no se pudieron leer: esos cuadros no salen. */
  readonly tabla = signal<CategoriaArca[]>([]);

  /** El último que se escribió: si ARCA rechaza la clave, no hay que volver a ponerlo. */
  cuitEscrito = '';

  readonly perfil = computed(() => this.estado()?.perfil ?? null);
  readonly lectura = computed(() => this.estado()?.lectura ?? null);
  readonly leyendo = computed(() => this.lectura()?.estado === 'leyendo');

  private reloj?: ReturnType<typeof setTimeout>;

  async iniciar() {
    try {
      this.estado.set(await firstValueFrom(this.api.estado()));
      this.sinConexion.set('');
      if (this.leyendo()) this.seguir();
      await this.traerMetricas();
    } catch (e) {
      this.sinConexion.set(this.motivo(e));
    }
  }

  entrar(cuit: string, clave: string, guardar: boolean) {
    this.cuitEscrito = cuit;
    return this.pedir(this.api.entrar({ cuit, clave, guardar }));
  }

  actualizar() {
    return this.pedir(this.api.actualizar());
  }

  cancelar() {
    return this.pedir(this.api.cancelar());
  }

  async olvidar() {
    const guardado = this.perfil()?.guardado;
    const si = await this.avisos.confirmar(guardado
      ? { titulo: '¿Borrar tus datos?', detalle: 'Se borran de tu PC tu CUIT, tu clave fiscal y tus métricas. En ARCA no cambia nada.', boton: 'Borrar', peligro: true }
      : { titulo: '¿Salir?', detalle: 'No guardaste tus datos: para volver a ver tus métricas vas a tener que ingresar de nuevo.', boton: 'Salir' });
    if (!si || !(await this.pedir(this.api.olvidar()))) return;
    this.cuitEscrito = '';
    this.metricas.set(null);
    if (guardado) this.avisos.mostrar('ok', 'No queda nada tuyo guardado en tu PC.', 'Datos borrados');
  }

  private motivo(e: unknown): string {
    if (!this.enCelular) return 'Fijate que «npm start» siga abierto y volvé a intentar.';
    // La PC respondió, pero con un problema: código equivocado, hora corrida o lector cerrado.
    if (e instanceof HttpErrorResponse && e.status && e.error?.error) return e.error.error;
    return 'Fijate que esté prendida, con «npm run celular» abierto y en la misma red, y volvé a intentar.';
  }

  private async pedir(p: Observable<EstadoGestor>): Promise<boolean> {
    try {
      this.estado.set(await firstValueFrom(p));
      if (this.leyendo()) this.seguir();
      return true;
    } catch (e) {
      this.avisos.error(e);
      return false;
    }
  }

  /** Mientras el bot lee, se pregunta cómo va. */
  private seguir() {
    clearTimeout(this.reloj);
    this.reloj = setTimeout(async () => {
      try {
        this.estado.set(await firstValueFrom(this.api.estado()));
        this.sinConexion.set('');
        if (!this.leyendo()) {
          await this.traerMetricas();
          if (this.lectura()?.estado === 'lista') this.avisos.mostrar('ok', 'Tus métricas están al día.');
          return;
        }
      } catch (e) {
        this.sinConexion.set(this.motivo(e));
      }
      this.seguir();
    }, CADA);
  }

  private async traerMetricas() {
    if (!this.perfil()) return this.metricas.set(null);
    const r = await firstValueFrom(this.api.metricas());
    this.ipc.set(r.ipc);
    this.metricas.set(r.metricas);
    if (!this.tabla().length) this.api.categoriasArca().subscribe({ next: (t) => this.tabla.set(t.categorias), error: () => undefined });
  }
}
