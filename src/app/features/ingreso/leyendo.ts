import { Component, computed, inject } from '@angular/core';
import { SesionStore } from '../../core/sesion.store';

/** Lo que va haciendo el bot mientras lee ARCA. */
@Component({
  selector: 'app-leyendo',
  template: `
    <section class="card flex flex-wrap items-center gap-3 px-5 py-4" role="status">
      <span class="girador girador-oscuro"></span>
      <div class="min-w-0 flex-1">
        <strong class="block">Leyendo tus datos en ARCA</strong>
        <span class="suave text-sm">{{ sesion.sinConexion() ? 'Sin conexión: se sigue intentando…' : paso() }}</span>
      </div>
      <button type="button" class="btn btn-secundario btn-sm" (click)="sesion.cancelar()">Cancelar</button>
    </section>
    <p class="tenue mt-3 text-center text-sm">Puede tardar unos minutos: ARCA es lenta. No cierres la app.</p>
  `,
})
export class Leyendo {
  protected readonly sesion = inject(SesionStore);
  protected readonly paso = computed(() => this.sesion.lectura()?.pasos.at(-1) ?? '');
}
