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
  styles: `
    :host { display: block; min-width: 0; }
    .monto-campo { position: relative; display: block; margin-top: 0.9rem; }
    .monto-campo span { position: absolute; left: 1rem; top: 50%; transform: translateY(-50%); font-size: 1.3rem; color: var(--color-tenue); pointer-events: none; }
    .monto-campo .input { height: 3.75rem; padding-left: 2.2rem; font: 700 1.4rem/1 var(--font-titulo); letter-spacing: -0.02em; }
    .monto-campo .input::placeholder { font-size: 1.1rem; font-weight: 500; letter-spacing: 0; }
    .rapidos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5rem; margin-top: 0.6rem; }
    .rapidos button { min-height: 2.75rem; border: 1.5px solid var(--color-borde); border-radius: 12px; background: #fff; color: var(--color-suave); font: 600 0.9rem/1 var(--font-sans); cursor: pointer; }
    .rapidos button[aria-pressed='true'] { border-color: var(--color-marca); background: var(--color-marca); color: #fff; }
    .habitual { display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.9rem 0 0.2rem; font-size: 0.92rem; color: var(--color-suave); cursor: pointer; }
    .habitual input { flex: none; width: 1.35rem; height: 1.35rem; margin: 0; accent-color: var(--color-marca); }
    .res { display: flex; gap: 0.8rem; margin-top: 0.9rem; padding: 1rem; border-radius: 14px; background: var(--color-ok-suave); }
    .res app-icono { color: var(--color-ok); }
    .res.ambar { background: var(--color-ambar-suave); } .res.ambar app-icono { color: var(--color-ambar); }
    .res.mal { background: var(--color-error-suave); } .res.mal app-icono { color: var(--color-error); }
    .res b { display: block; line-height: 1.35; }
    .res span { display: block; margin-top: 0.25rem; font-size: 0.92rem; line-height: 1.45; color: var(--color-suave); }
  `,
  template: `
    <section class="card" aria-labelledby="t-simulador">
      <h2 id="t-simulador" class="titulo">¿Y si hacés una factura de…?</h2>
      <label class="monto-campo"><span aria-hidden="true">$</span><input class="input" type="text" inputmode="numeric" autocomplete="off" aria-label="Monto de la factura" placeholder="Escribí el monto" [value]="monto() ? NUM.format(monto()) : ''" (input)="escribir($any($event.target))" /></label>
      <div class="rapidos">@for (r of rapidos; track r) { <button type="button" [attr.aria-pressed]="monto() === r" (click)="monto.set(monto() === r ? 0 : r)">{{ r / 1000000 }} {{ r === 1000000 ? 'millón' : 'millones' }}</button> }</div>
      @if (habitual(); as h) {
        <label class="habitual"><input type="checkbox" [checked]="contar()" (change)="contar.set($any($event.target).checked)" /> Sumar también lo que solés facturar hasta el cierre ({{ ars(h) }})</label>
      }
      <div role="status">
        @if (r(); as x) {
          <div class="res" [class]="x.excluido || x.con === 'EXCEDE_K' ? 'mal' : x.sube || x.con > x.actual ? 'ambar' : 'ok'">
            <app-icono [nombre]="x.excluido || x.con === 'EXCEDE_K' || x.con > x.actual ? 'alerta' : 'okCirculo'" [tam]="22" />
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
      <p class="nota">Es solo una cuenta: no emite ni guarda nada. Usa los topes vigentes y lo facturado {{ leido() ? 'hasta el ' + leido() : 'según la última lectura' }}, y cuenta para el cierre del {{ cierre() }}. No mira superficie, energía, alquileres ni precio unitario, que también pueden cambiar la categoría.</p>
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
