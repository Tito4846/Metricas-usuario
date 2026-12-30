import { Component, computed, effect, input, signal } from '@angular/core';
import { habitualAlCierre, simular } from '@shared/conclusiones';
import type { CategoriaArca, Cliente, MetricasCliente } from '@shared/models';
import { Icono } from '../../ui/icono';
import { ars, ars2 } from '../../core/formato';

const NUM = new Intl.NumberFormat('es-AR');
/** Hasta 12 cifras: más es un error de tipeo. */
const CIFRAS = 12;

/** «¿Y si factura…?»: en qué categoría quedaría y cuánto pagaría con una factura más. No guarda ni emite nada. */
@Component({
  selector: 'app-simulador',
  imports: [Icono],
  styleUrl: './metricas.css',
  styles: `
    :host { display: block; min-width: 0; }
    .i-pregunta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
    .i-monto { position: relative; flex: 1 1 200px; max-width: 260px; }
    .i-monto span { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--m-suave); pointer-events: none; }
    .i-monto input { padding-left: 28px; font-size: 17px; font-weight: 650; font-variant-numeric: tabular-nums; }
    .i-rapido { min-height: 38px; padding: 0 13px; border: 1px solid var(--color-borde-fuerte); border-radius: 999px; background: #fff; color: var(--m-medio); font: inherit; font-size: 13.5px; cursor: pointer; }
    .i-rapido:hover { border-color: var(--color-marca); color: var(--color-marca-texto); }
    .i-rapido[aria-pressed='true'] { border-color: var(--color-marca); background: var(--color-marca-suave); color: var(--color-marca-texto); font-weight: 650; }
    .i-rapido:focus-visible { outline: 2px solid var(--color-marca); outline-offset: 1px; }
    .i-habitual { display: flex; align-items: flex-start; gap: 9px; margin-top: 12px; font-size: 14px; color: var(--m-medio); cursor: pointer; }
    .i-habitual input { margin-top: 3px; }
    .i-res { display: flex; gap: 12px; margin-top: 14px; padding: 13px 15px; border-radius: 10px; background: var(--color-ok-suave); }
    .i-res app-icono { flex: none; margin-top: 1px; color: var(--color-ok); }
    .i-res.ambar { background: var(--color-aviso-suave); } .i-res.ambar app-icono { color: #b07a1e; }
    .i-res.mal { background: var(--color-error-suave); } .i-res.mal app-icono { color: var(--color-error); }
    .m-card .i-aclara { margin-top: 12px; }
    .i-res b { display: block; font-size: 16px; color: var(--m-titulo); }
    .i-res span { display: block; margin-top: 2px; font-size: 14px; line-height: 1.45; color: var(--m-medio); }
  `,
  template: `
    <section class="m-card" aria-labelledby="t-simulador">
      <h2 id="t-simulador" class="m-h2">¿Y si hacés una factura de…?</h2>
      <div class="i-pregunta">
        <label class="i-monto"><span aria-hidden="true">$</span><input class="input" type="text" inputmode="numeric" autocomplete="off" aria-label="Monto de la factura" placeholder="Escribí el monto" [value]="monto() ? NUM.format(monto()) : ''" (input)="escribir($any($event.target))" /></label>
        @for (r of rapidos; track r) { <button type="button" class="i-rapido" [attr.aria-pressed]="monto() === r" (click)="monto.set(r)">{{ r / 1000000 }} {{ r === 1000000 ? 'millón' : 'millones' }}</button> }
        @if (monto()) { <button type="button" class="btn-link" (click)="monto.set(0)">Borrar</button> }
      </div>
      @if (habitual(); as h) {
        <label class="i-habitual"><input type="checkbox" [checked]="contar()" (change)="contar.set($any($event.target).checked)" /> Sumar también lo que solés facturar hasta el cierre ({{ ars(h) }})</label>
      }
      <div role="status">
        @if (r(); as x) {
          <div class="i-res" [class]="x.excluido || x.con === 'EXCEDE_K' ? 'mal' : x.sube || x.con > x.actual ? 'ambar' : 'ok'">
            <app-icono [nombre]="x.excluido || x.con === 'EXCEDE_K' || x.con > x.actual ? 'alerta' : 'okCirculo'" [tam]="20" />
            <div>
              @if (x.excluido) {
                <b>{{ x.excluido === 'ya' ? 'Ya superaste el tope máximo del Monotributo, con o sin esta factura' : 'Quedarías excluido del Monotributo' }}</b>
                <span>{{ x.excluido === 'ya' ? 'Los' : 'Con esta factura, los' }} últimos 365 días {{ x.excluido === 'ya' ? 'suman' : 'sumarían' }} más que el tope de la K. La exclusión no espera a la recategorización.</span>
              } @else if (x.con === 'EXCEDE_K') {
                <b>{{ x.sin === 'EXCEDE_K' ? 'A este ritmo superás el tope del Monotributo, con o sin esta factura' : 'Superarías el tope máximo del Monotributo' }}</b>
                <span>Sumarías {{ ars(redondo(x.total)) }} al cierre, más que el tope de la K.</span>
              } @else {
                <b>{{ x.sube ? 'Pasarías de la ' + x.actual + ' a la ' + x.con : x.con > x.actual ? 'Ya te corresponde la ' + x.con + ', con o sin esta factura' : 'No subís: seguís entrando en la ' + x.actual }}</b>
                @if (x.sube && x.sin > x.actual) { <span>Sin esta factura ya te corresponde la {{ x.sin }}.</span> }
                @if (x.cuota && x.cuota.diferencia > 0) { <span>Tu cuota iría de {{ ars2(x.cuota.hoy) }} a {{ ars2(x.cuota.nueva) }}: {{ ars2(x.cuota.diferencia) }} más por mes, sin contar Ingresos Brutos.</span> }
                <span>Después te quedarían {{ ars(redondo(x.queda ?? 0)) }} hasta el tope de la {{ x.con > x.actual ? x.con : x.actual }}.</span>
              }
            </div>
          </div>
        }
      </div>
      <p class="m-chica i-aclara">Es solo una cuenta: no emite ni guarda nada. Usa los topes vigentes y lo facturado {{ leido() ? 'hasta el ' + leido() : 'según la última lectura' }}, y cuenta para el cierre del {{ cierre() }}. No mira superficie, energía, alquileres ni precio unitario, que también pueden cambiar la categoría.</p>
    </section>
  `,
})
export class Simulador {
  readonly m = input.required<MetricasCliente>();
  readonly cliente = input.required<Cliente | null>();
  readonly tabla = input.required<CategoriaArca[]>();

  protected readonly NUM = NUM;
  protected readonly ars = ars;
  protected readonly ars2 = ars2;
  protected readonly redondo = Math.round;
  protected readonly rapidos = [1_000_000, 5_000_000, 10_000_000];
  protected readonly monto = signal(0);
  protected readonly contar = signal(true);
  protected readonly habitual = computed(() => habitualAlCierre(this.m()));
  protected readonly r = computed(() => simular(this.m(), this.cliente(), this.tabla(), this.monto(), this.contar()));
  /** Lo facturado después de este día no está en la cuenta. */
  protected readonly leido = computed(() => {
    const f = this.m().ultima_actualizacion;
    return f ? new Date(f).toLocaleDateString('es-AR') : '';
  });
  protected readonly cierre = computed(() => this.m().recategorizacion.cierre.split('-').reverse().slice(0, 2).join('/'));
  private readonly cuit = computed(() => this.m().cuit);

  constructor() {
    // Al pasar a la ficha de otro cliente se empieza de cero.
    effect(() => {
      this.cuit();
      this.monto.set(0);
      this.contar.set(true);
    });
  }

  /** Acepta «5000000», «5.000.000» o «$ 5.000.000,50» (los centavos no cambian nada) y lo muestra con puntos. */
  protected escribir(campo: HTMLInputElement) {
    const n = Number(campo.value.split(',')[0].replace(/\D/g, '').slice(0, CIFRAS));
    this.monto.set(n);
    campo.value = n ? NUM.format(n) : '';
  }
}
