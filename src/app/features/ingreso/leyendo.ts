import { Component, computed, inject } from '@angular/core';
import { SesionStore } from '../../core/sesion.store';
import { Icono } from '../../ui/icono';

/** Lo que va haciendo el bot mientras lee ARCA. */
@Component({
  selector: 'app-leyendo',
  imports: [Icono],
  styles: `
    :host { display: block; }
    ol { display: flex; flex-direction: column; gap: 0.7rem; margin: 1.1rem 0 0; padding: 0; list-style: none; font-size: 0.95rem; color: var(--color-suave); }
    li { display: flex; align-items: flex-start; gap: 0.7rem; }
    li app-icono { margin-top: 0.1rem; }
    li .girador { margin: 0.15rem 0.05rem 0; }
    li:last-child { color: var(--color-texto); font-weight: 650; }
    .btn { width: 100%; margin-top: 1.25rem; }
  `,
  template: `
    <section class="card" role="status">
      <h2 class="titulo">Leyendo tus datos en ARCA</h2>
      <p class="bajada">Puede tardar unos minutos: ARCA es lenta. No cierres la app.</p>
      <ol>
        @for (p of hechos(); track $index) { <li><app-icono nombre="ok" [tam]="20" [trazo]="2.4" /><span>{{ p }}</span></li> }
        <li><span class="girador"></span><span>{{ sesion.sinConexion() ? 'Sin conexión: se sigue intentando…' : (pasos().at(-1) ?? 'Conectando…') }}</span></li>
      </ol>
      <button type="button" class="btn btn-secundario" (click)="sesion.cancelar()">Cancelar</button>
    </section>
  `,
})
export class Leyendo {
  protected readonly sesion = inject(SesionStore);
  protected readonly pasos = computed(() => this.sesion.lectura()?.pasos ?? []);
  /** Los últimos que ya terminó. */
  protected readonly hechos = computed(() => this.pasos().slice(0, -1).slice(-3));
}
