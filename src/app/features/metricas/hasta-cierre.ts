import { Component, computed, input } from '@angular/core';
import { cambioCuota, margenHastaCierre } from '@shared/conclusiones';
import type { CategoriaArca, Cliente, MetricasCliente } from '@shared/models';
import { Icono } from '../../ui/icono';
import { ars, ars2 } from '../../core/formato';

/** Cuánto se puede facturar hasta la recategorización y qué cuota toca después. */
@Component({
  selector: 'app-hasta-cierre',
  imports: [Icono],
  host: { class: 'pila' },
  styles: `
    .cuotas { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.3rem 0.9rem; margin-top: 0.75rem; }
    .cuotas small { display: block; font-size: 0.88rem; color: var(--color-suave); }
    .cuotas .antes .monto { font-size: 1.15rem; font-weight: 600; color: var(--color-suave); }
    .cuotas app-icono { margin-bottom: 0.3rem; color: var(--color-tenue); }
    .dif { margin-top: 0.5rem; font-weight: 650; }
  `,
  template: `
    @if (margen(); as g) {
      <section class="card" aria-labelledby="t-margen">
        <h2 id="t-margen" class="titulo">{{ g.dias === 0 ? 'Hoy cierra el semestre' : 'Hasta el cierre del ' + dia(g.cierre) }}</h2>
        <div class="cuotas"><div><small>{{ g.porMes == null ? 'Podés facturar' : 'Podés facturar por mes' }}</small><b class="monto">{{ entero(g.porMes ?? g.total) }}</b></div></div>
        <p class="dif">{{ g.pasada ? 'Para no pasar también de la ' + g.letra + '.' : 'Para quedarte en la ' + g.letra + '.' }}</p>
        <p class="nota">
          @if (g.porMes != null) { En total, {{ entero(g.total) }}. }
          @if (g.promedio) { Venís facturando {{ entero(g.promedio) }} por mes en promedio. }
          Al cierre los meses más viejos ya no cuentan. Según la última lectura y los topes vigentes.
        </p>
      </section>
    }
    @if (cuota(); as q) {
      <section class="card" aria-labelledby="t-cuota">
        <h2 id="t-cuota" class="titulo">{{ q.motivo === 'igual' ? 'Cuota mensual' : q.motivo === 'proyectada' ? 'Cuota si pasás a la ' + q.hasta.letra : 'Cuota con la categoría ' + q.hasta.letra }}</h2>
        @if (q.motivo === 'igual') {
          <div class="cuotas"><div><small>Categoría {{ q.desde.letra }}</small><b class="monto">{{ ars2(q.desde.importe) }}</b></div></div>
          <p class="dif">No cambia: seguís en la misma categoría.</p>
        } @else {
          <div class="cuotas">
            <div class="antes"><small>Hoy, en la {{ q.desde.letra }}</small><b class="monto">{{ ars2(q.desde.importe) }}</b></div>
            <app-icono nombre="flecha" [tam]="18" />
            <div><small>En la {{ q.hasta.letra }}</small><b class="monto">{{ ars2(q.hasta.importe) }}</b></div>
          </div>
          <p class="dif" [class.t-mal]="q.diferencia > 0" [class.t-ok]="q.diferencia < 0">{{ q.diferencia ? 'Pagarías ' + ars2(abs(q.diferencia)) + (q.diferencia < 0 ? ' menos' : ' más') + ' por mes.' : 'Pagarías lo mismo.' }}</p>
        }
        <p class="nota">Cuenta {{ juntar(q.conceptos) }}, con los valores vigentes.
          @if (q.provincial) { Aparte pagás {{ ars2(q.provincial) }} de Ingresos Brutos u otros{{ q.motivo === 'igual' ? '' : ', que también puede cambiar' }}. }
          @if (!q.segunCliente) { No se sabe qué conceptos pagás: puede ser menos si sos jubilado o empleado. }
          @if (q.distinta) { Tu última cuota en ARCA no coincide con la tabla: tomalo como estimación. }
        </p>
      </section>
    }
  `,
})
export class HastaCierre {
  readonly m = input.required<MetricasCliente>();
  readonly cliente = input.required<Cliente | null>();
  readonly tabla = input.required<CategoriaArca[]>();

  protected readonly entero = (n: number) => ars(Math.round(n));
  protected readonly juntar = (l: string[]) => new Intl.ListFormat('es').format(l);
  protected readonly ars2 = ars2;
  protected readonly abs = Math.abs;
  protected readonly dia = (iso: string) => iso.slice(5).split('-').reverse().join('/');
  protected readonly cuota = computed(() => cambioCuota(this.m(), this.cliente(), this.tabla()));
  protected readonly margen = computed(() => margenHastaCierre(this.m(), this.tabla()));
}
