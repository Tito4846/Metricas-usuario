import { Component, computed, input } from '@angular/core';
import { cambioCuota, conclusiones, margenHastaCierre } from '@shared/conclusiones';
import { NOMBRE_PRIORIDAD, prioridadDe } from '@shared/prioridad';
import type { CategoriaArca, Cliente, MetricasCliente } from '@shared/models';
import { Icono } from '../../ui/icono';
import { ars, ars2 } from '../../core/formato';
import { Simulador } from './simulador';

/** Lo primero de la ficha: qué hacer, cuánto pagarías y cuánto podés facturar hasta el cierre. */
@Component({
  selector: 'app-que-hacer',
  imports: [Icono, Simulador],
  styleUrl: './metricas.css',
  styles: `
    :host { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .q-nivel { display: inline-block; margin-left: 8px; padding: 3px 10px; border-radius: 6px; background: #edf0f4; color: #475569; font-size: 13px; font-weight: 600; letter-spacing: 0; vertical-align: 2px; }
    .q-nivel.urgente { background: #fbe9e8; color: #92292b; } .q-nivel.pronto { background: #fbf0d9; color: #744a0c; } .q-nivel.seguir { background: #e8eefb; color: #1f479e; } .q-nivel.al_dia { background: #e6f4ec; color: #1f5c39; }
    ul { display: flex; flex-direction: column; gap: 14px; margin: 14px 0 0; padding: 0; list-style: none; }
    li { display: flex; gap: 12px; }
    li app-icono { flex: none; margin-top: 2px; color: var(--m-suave); }
    li.mal app-icono { color: var(--color-error); } li.ambar app-icono { color: #b07a1e; } li.ok app-icono { color: var(--color-ok); }
    li b { display: block; font-size: 16px; line-height: 1.35; color: var(--m-titulo); }
    li.mal b { color: var(--color-error-texto); }
    li span { display: block; margin-top: 1px; font-size: 14px; line-height: 1.45; color: var(--m-medio); }
    .q-par { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr)); gap: 16px; }
    .q-cuota { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 6px 14px; margin-top: 12px; }
    .q-cuota small { display: block; font-size: 13px; color: var(--m-suave); }
    .q-cuota b { font-size: 21px; font-weight: 700; color: var(--m-titulo); font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
    .q-cuota .antes b { font-size: 17px; font-weight: 600; color: var(--m-medio); }
    .q-cuota app-icono { margin-bottom: 6px; color: var(--m-suave); }
    .q-dif { margin: 8px 0 0; font-size: 14.5px; font-weight: 600; color: var(--m-titulo); }
    .q-nota { margin: 8px 0 0; font-size: 13px; line-height: 1.45; color: var(--m-suave); }
  `,
  template: `
    @if (lista().length) {
      <section class="m-card" [class.roja]="lista()[0].tono === 'mal'" aria-labelledby="t-que-hacer">
        <h2 id="t-que-hacer" class="m-h2">Qué hacer <span class="q-nivel" [class]="nivel()">{{ NOMBRE[nivel()] }}</span></h2>
        <ul>
          @for (c of lista(); track c.titulo) {
            <li [class]="c.tono"><app-icono [nombre]="c.tono === 'ok' ? 'okCirculo' : c.tono === 'info' ? 'info' : 'alerta'" [tam]="19" /><div><b>{{ c.titulo }}</b><span>{{ c.detalle }}</span></div></li>
          }
        </ul>
      </section>
    }
    @if (cuota() || margen()) {
      <div class="q-par">
        @if (cuota(); as q) {
          <section class="m-card" aria-labelledby="t-cuota">
            <h2 id="t-cuota" class="m-h2">{{ q.motivo === 'igual' ? 'Cuota mensual' : q.motivo === 'proyectada' ? 'Cuota si pasás a la ' + q.hasta.letra : 'Cuota con la categoría ' + q.hasta.letra }}</h2>
            @if (q.motivo === 'igual') {
              <div class="q-cuota"><div><small>Categoría {{ q.desde.letra }}</small><b>{{ ars2(q.desde.importe) }}</b></div></div>
              <p class="q-dif">No cambia: seguís en la misma categoría.</p>
            } @else {
              <div class="q-cuota">
                <div class="antes"><small>Hoy, cat. {{ q.desde.letra }}</small><b>{{ ars2(q.desde.importe) }}</b></div>
                <app-icono nombre="flecha" [tam]="18" />
                <div><small>Cat. {{ q.hasta.letra }}</small><b>{{ ars2(q.hasta.importe) }}</b></div>
              </div>
              <p class="q-dif" [class.m-rojo-t]="q.diferencia > 0" [class.m-verde-t]="q.diferencia < 0">{{ 'Pagarías' }} {{ ars2(abs(q.diferencia)) }} {{ q.diferencia < 0 ? 'menos' : 'más' }} por mes.</p>
            }
            <p class="q-nota">Cuenta {{ juntar(q.conceptos) }}, con los valores vigentes.
              @if (q.provincial) { Aparte pagás {{ ars2(q.provincial) }} de Ingresos Brutos u otros{{ q.motivo === 'igual' ? '' : ', que también puede cambiar' }}. }
              @if (!q.segunCliente) { No se sabe qué conceptos pagás: puede ser menos si sos jubilado o empleado. }
              @if (q.distinta) { Tu última cuota en ARCA no coincide con la tabla: tomalo como estimación. }
            </p>
          </section>
        }
        @if (margen(); as g) {
          <section class="m-card" aria-labelledby="t-margen">
            <h2 id="t-margen" class="m-h2">Cuánto podés facturar</h2>
            <div class="q-cuota"><div><small>{{ g.porMes == null ? (g.dias === 0 ? 'Hoy' : 'Hasta el ' + dia(g.cierre)) : 'Por mes, hasta el ' + dia(g.cierre) }}</small><b>{{ entero(g.porMes ?? g.total) }}</b></div></div>
            <p class="q-dif">{{ g.pasada ? 'Para no pasar también de la ' + g.letra + '.' : 'Para quedarte en la ' + g.letra + '.' }}</p>
            <p class="q-nota">
              @if (g.porMes != null) { En total, {{ entero(g.total) }}. }
              @if (g.promedio) { Venís facturando {{ entero(g.promedio) }} por mes en promedio. }
              Según la última lectura y los topes vigentes.
            </p>
          </section>
        }
      </div>
    }
    @if (m().series && tabla().length) { <app-simulador [m]="m()" [cliente]="cliente()" [tabla]="tabla()" /> }
  `,
})
export class QueHacer {
  readonly m = input.required<MetricasCliente>();
  readonly cliente = input.required<Cliente | null>();
  readonly tabla = input.required<CategoriaArca[]>();

  protected readonly entero = (n: number) => ars(Math.round(n));
  protected readonly juntar = (l: string[]) => new Intl.ListFormat('es').format(l);
  protected readonly ars2 = ars2;
  protected readonly abs = Math.abs;
  protected readonly dia = (iso: string) => iso.slice(5).split('-').reverse().join('/');
  protected readonly lista = computed(() => conclusiones(this.m(), new Date(), this.tabla(), this.cliente()?.actividad));
  protected readonly nivel = computed(() => prioridadDe(this.m(), new Date(), this.tabla(), this.cliente()?.actividad).nivel);
  protected readonly NOMBRE = NOMBRE_PRIORIDAD;
  protected readonly cuota = computed(() => cambioCuota(this.m(), this.cliente(), this.tabla()));
  protected readonly margen = computed(() => margenHastaCierre(this.m(), this.tabla()));
}
