import { Component, computed, input } from '@angular/core';

/** «24,7 M», «850 mil». */
export const corto = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : n >= 1000 ? `${Math.round(n / 1000).toLocaleString('es-AR')} mil` : String(Math.round(n));

/**
 * Las categorías como escalones, con la altura de su tope a escala, y hasta dónde llega lo facturado.
 * Lo que falta para llenar el tuyo es lo que todavía podés facturar.
 */
@Component({
  selector: 'app-escalera',
  host: { role: 'img', '[attr.aria-label]': 'rotulo()' },
  styles: `
    :host { display: block; margin-top: 2.4rem; }
    .cols { position: relative; display: flex; align-items: flex-end; gap: 5px; height: 7.5rem; padding-right: 3.6rem; }
    .cols > div { position: relative; flex: 1; border-radius: 6px 6px 0 0; background: rgb(255 255 255 / 0.17); }
    .cols > div > i { position: absolute; inset: auto 0 0; border-radius: inherit; background: rgb(255 255 255 / 0.5); transform-origin: bottom; animation: llenar 0.7s cubic-bezier(0.2, 0.8, 0.3, 1) backwards; }
    .cols > .tuya { background: rgb(255 255 255 / 0.2); box-shadow: 0 0 0 2px #fff; }
    .cols > .tuya > i { background: #fff; }
    .tope { position: absolute; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%); font-size: 0.8rem; font-weight: 700; white-space: nowrap; }
    .nivel { position: absolute; left: 0; right: 0; border-top: 1.5px dashed rgb(255 255 255 / 0.75); }
    .nivel span { position: absolute; right: 0; bottom: 3px; font-size: 0.8rem; font-weight: 700; line-height: 1.15; text-align: right; }
    .letras { display: flex; gap: 5px; margin-top: 0.4rem; padding-right: 3.6rem; font-size: 0.9rem; font-weight: 600; text-align: center; color: rgb(255 255 255 / 0.82); }
    .letras span { flex: 1; }
    .letras .tuya { font-weight: 800; color: #fff; }
    @keyframes llenar { from { transform: scaleY(0); } }
    @media (min-width: 900px) { :host { margin-top: 1.5rem; } .cols { height: 10rem; } }
  `,
  template: `
    <div class="cols">
      @for (t of tramos(); track t.letra) {
        <div [class.tuya]="t.tuya" [style.height.%]="t.alto">@if (t.lleno) { <i [style.height.%]="t.lleno"></i> }@if (t.tuya) { <span class="tope">{{ corto(t.tope) }}</span> }</div>
      }
      <div class="nivel" style="flex: none; background: none; border-radius: 0" [style.bottom.%]="nivel()"><span>{{ corto(facturado()) }}</span></div>
    </div>
    <div class="letras">@for (t of tramos(); track t.letra) { <span [class.tuya]="t.tuya">{{ t.letra }}</span> }</div>
  `,
})
export class Escalera {
  readonly topes = input.required<{ letra: string; ingresosBrutos: number }[]>();
  readonly facturado = input.required<number>();
  /** La categoría en la que está. */
  readonly tuya = input<string | null | undefined>(null);

  protected readonly corto = corto;
  /** Unas pocas alrededor de la suya: con las once, las primeras no se distinguen. */
  private readonly cerca = computed(() => {
    const orden = [...this.topes()].sort((a, b) => a.letra.localeCompare(b.letra));
    const alcanza = orden.findIndex((c) => c.ingresosBrutos >= this.facturado());
    const propia = orden.findIndex((c) => c.letra === this.tuya());
    const llega = alcanza < 0 ? orden.length - 1 : alcanza;
    const hasta = Math.min(orden.length - 1, Math.max(llega, propia) + 2);
    return orden.slice(Math.max(0, Math.min(llega, propia < 0 ? llega : propia, hasta - 5)), hasta + 1);
  });
  /** Si se pasó de la K, la escala llega hasta lo facturado. */
  private readonly maximo = computed(() => Math.max(this.facturado(), ...this.cerca().map((c) => c.ingresosBrutos)) || 1);
  protected readonly nivel = computed(() => (this.facturado() / this.maximo()) * 100);
  protected readonly tramos = computed(() => {
    const f = this.facturado();
    const propia = this.tuya() ?? '';
    let llego = false;
    return this.cerca().map(({ letra, ingresosBrutos: tope }) => {
      // Se llenan los escalones hasta el que alcanza y, si está más arriba, el suyo.
      const llena = !llego || letra <= propia;
      llego ||= tope >= f;
      return { letra, tope, tuya: letra === propia, alto: (tope / this.maximo()) * 100, lleno: llena ? Math.min(100, (f / tope) * 100) : 0 };
    });
  });
  protected readonly rotulo = computed(() => {
    const t = this.topes().find((c) => c.letra === this.tuya());
    return `Facturaste ${corto(this.facturado())} en 12 meses${t ? `. El tope de tu categoría, la ${t.letra}, es ${corto(t.ingresosBrutos)}` : ''}.`;
  });
}
