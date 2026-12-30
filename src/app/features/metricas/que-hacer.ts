import { Component, computed, input } from '@angular/core';
import { conclusiones } from '@shared/conclusiones';
import { NOMBRE_PRIORIDAD, prioridadDe } from '@shared/prioridad';
import type { CategoriaArca, Cliente, MetricasCliente } from '@shared/models';
import { Icono } from '../../ui/icono';

const CHIP = { urgente: 'mal', pronto: 'ambar', seguir: '', al_dia: 'ok', sin_datos: '' } as const;

/** Lo primero de la ficha: qué hacer. */
@Component({
  selector: 'app-que-hacer',
  imports: [Icono],
  styles: `
    ul { margin: 0.75rem 0 0; padding: 0; list-style: none; }
    li { display: flex; gap: 0.85rem; padding: 0.85rem 0; border-top: 1px solid var(--color-linea); }
    li:first-child { border-top: 0; }
    li:last-child { padding-bottom: 0; }
    li app-icono { margin-top: 0.05rem; color: var(--color-suave); }
    li.mal app-icono { color: var(--color-error); } li.ambar app-icono { color: var(--color-ambar-vivo); } li.ok app-icono { color: var(--color-ok); }
    b { display: block; line-height: 1.35; }
    li span { display: block; margin-top: 0.15rem; font-size: 0.92rem; line-height: 1.45; color: var(--color-suave); }
  `,
  template: `
    @if (lista().length) {
      <section class="card" aria-labelledby="t-que-hacer">
        <div class="cab-chip"><h2 id="t-que-hacer" class="titulo">Qué hacer</h2><span class="chip" [class]="CHIP[nivel()]">{{ NOMBRE[nivel()] }}</span></div>
        <ul>
          @for (c of lista(); track c.titulo) {
            <li [class]="c.tono"><app-icono [nombre]="c.tono === 'ok' ? 'okCirculo' : c.tono === 'info' ? 'info' : 'alerta'" [tam]="22" /><div><b>{{ c.titulo }}</b><span>{{ c.detalle }}</span></div></li>
          }
        </ul>
      </section>
    }
  `,
})
export class QueHacer {
  readonly m = input.required<MetricasCliente>();
  readonly cliente = input.required<Cliente | null>();
  readonly tabla = input.required<CategoriaArca[]>();

  protected readonly lista = computed(() => conclusiones(this.m(), new Date(), this.tabla(), this.cliente()?.actividad));
  protected readonly nivel = computed(() => prioridadDe(this.m(), new Date(), this.tabla(), this.cliente()?.actividad).nivel);
  protected readonly NOMBRE = NOMBRE_PRIORIDAD;
  protected readonly CHIP = CHIP;
}
