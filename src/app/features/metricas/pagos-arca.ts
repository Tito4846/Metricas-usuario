import { Component, ElementRef, computed, input, signal, viewChild } from '@angular/core';
import { avancePagos, avisoPagos, desgloseDeuda, detalleCuota, deudaPorAnio, fechaPagos, hayPagos, mesesBaja, mesesDeuda, partesDeuda, periodosAdeudados, periodosBaja, textoDebito, textoPeriodos, tiposDeuda } from '@shared/pagos';
import type { DatosPagosArca } from '@shared/models';
import { Icono } from '../../ui/icono';
import { ars2 } from '../../core/formato';

/** «Pagos»: lo adeudado según CCMA, la cuota vigente y el detalle de la deuda. */
@Component({
  selector: 'app-pagos-arca',
  imports: [Icono],
  host: { class: 'columnas' },
  styles: `
    .riesgo { margin-top: 1.1rem; margin-bottom: 0.5rem; font-size: 0.95rem; font-weight: 650; }
    .p-tabla { width: 100%; border-collapse: collapse; font-size: 0.86rem; font-variant-numeric: tabular-nums; }
    .p-tabla :is(th, td) { padding: 0.55rem 0.6rem; border-bottom: 1px solid var(--color-linea); text-align: right; white-space: nowrap; }
    .p-tabla th { font-weight: 650; color: var(--color-suave); }
    .p-tabla :is(th, td):nth-child(-n + 2) { text-align: left; }
    .p-tabla td:last-child { font-weight: 700; }
    .p-tabla .t-anio th { text-align: left; color: var(--color-texto); background: var(--color-superficie-2); }
    .d-meses { margin: 0; padding: 0; border: 0; min-width: 0; }
    .d-meses legend { padding: 0; font: 750 1.05rem/1.3 var(--font-titulo); }
    .d-anio { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.1rem 0.5rem; margin-top: 0.75rem; padding: 0.6rem 0.8rem; border-radius: 12px; background: var(--color-superficie-2); font-size: 0.95rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .d-anio small { flex: 1; font-size: 0.84rem; font-weight: 400; color: var(--color-tenue); }
    .d-mes { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 0.2rem 0.8rem; padding: 0.9rem 0.2rem; border-bottom: 1px solid var(--color-linea); cursor: pointer; }
    .d-mes input { width: 1.35rem; height: 1.35rem; margin: 0; accent-color: var(--color-tinta); }
    .d-mes b { font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .d-mes em { display: block; font-size: 0.84rem; font-style: normal; color: var(--color-tenue); }
    .d-mes small { grid-column: 2 / -1; font-size: 0.84rem; color: var(--color-suave); }
    .d-mes small .no { color: var(--color-tenue); }
    .d-mes i { font-style: normal; font-weight: 700; }
    summary { padding: 0.7rem 0; font-size: 0.93rem; font-weight: 650; color: var(--color-enlace); cursor: pointer; }
    .dialogo-pie b { font: 750 1.3rem/1 var(--font-titulo); font-variant-numeric: tabular-nums; }
  `,
  template: `
    @let p = pagos();
    @if (visible()) {
      <article class="card">
        <div class="cab-chip"><h2 class="titulo">Deuda</h2><span class="chip" [class]="aviso().tono">{{ aviso().texto }}</span></div>
        <p class="riesgo">Riesgo de baja automática<span class="que-es" tabindex="0" role="note" [attr.aria-label]="ayudaRiesgo" [title]="ayudaRiesgo">i</span></p>
        <div class="barra" role="progressbar" aria-label="Riesgo de baja automática: períodos adeudados consecutivos" aria-valuemin="0" aria-valuemax="10" [attr.aria-valuenow]="limitar(consecutivos())">
          <i [class]="aviso().tono" [style.width.%]="avance()"></i>
        </div>
        <div class="escala" aria-hidden="true"><span>0</span><span>10 períodos: baja</span></div>
        <div class="datos">
          <div class="dato"><span>Períodos adeudados seguidos @if (mesesConsecutivos(); as x) { <small>{{ x }}</small> }</span><b>{{ consecutivos() }}@if (adeudados()) { <small>{{ adeudados() }} en total</small> }</b></div>
          @let d = desglose();
          <div class="dato"><span>De este año<span class="que-es" tabindex="0" role="note" [attr.aria-label]="ayudaPendiente" [title]="ayudaPendiente">i</span><small>{{ d.actual.detalle }}</small></span><b [class]="d.actual.total > 0 ? 't-mal' : 't-ok'">{{ ars2(d.actual.total) }}</b></div>
          @if (d.anteriores; as a) {
            <div class="dato"><span>De años anteriores<small>{{ a.detalle }}</small></span><b class="t-mal">{{ ars2(a.total) }}</b></div>
            <div class="dato-partes">@for (c of a.conceptos; track c.nombre) { <div><span>{{ c.nombre }}</span>@if (a.conceptos.length > 1) { <span>{{ ars2(c.total) }}</span> }</div> }</div>
          }
        </div>
        @if (p.composicion_deuda.length) {
          <button type="button" class="btn btn-secundario mt-3 w-full" (click)="abrir()" aria-haspopup="dialog">Ver la deuda mes por mes</button>
        }
        @if (p.estado !== 'ok') { <p class="nota t-mal">No se pudo actualizar: {{ p.mensaje_estado }} Se muestra lo último que se leyó bien.</p> }
        <p class="nota">Según CCMA y Portal Monotributo. Leído el {{ fecha() }}.</p>
      </article>
      <article class="card">
        <h2 class="titulo">Cuota mensual</h2>
        @if (p.cuota_mensual) {
          <p class="monto mt-2">{{ ars2(p.cuota_mensual) }}</p>
          @if (p.categoria_vigente) { <p class="bajada">Categoría {{ p.categoria_vigente }}</p> }
        }
        <div class="datos">
          @for (c of cuota(); track c.concepto) { <div class="dato"><span>{{ c.concepto }}</span><b>{{ ars2(c.importe) }}</b></div> }
          <div class="dato"><span>Débito automático</span><b>{{ debito() }}</b></div>
        </div>
      </article>
    } @else {
      <article class="card"><h2 class="titulo">Sin datos de pagos</h2><p class="bajada">{{ p.mensaje_estado }}</p></article>
    }

    <dialog #dialogo class="modal" aria-labelledby="t-composicion" (click)="alFondo($event)">
      <header class="dialogo-cab">
        <div>
          <h2 id="t-composicion" class="titulo">Tu deuda con ARCA</h2>
          <p class="bajada">Leída el {{ fecha() }}</p>
        </div>
        <button type="button" class="btn-icono" (click)="cerrar()" aria-label="Cerrar"><app-icono nombre="cerrar" [tam]="22" /></button>
      </header>
      <div class="dialogo-cuerpo">
        @let t = tipos();
        <div class="datos">
          <div class="dato"><span>Deuda total<small>{{ adeudados() }} {{ adeudados() === 1 ? 'período adeudado' : 'períodos adeudados' }}</small></span><b class="t-mal">{{ ars2(p.pendiente_pago) }}</b></div>
          <div class="dato"><span>Cuotas de Monotributo impagas<small>Son las que cuentan para la baja automática</small></span><b [class]="t.cuotas > 0 ? 't-mal' : 't-ok'">{{ ars2(t.cuotas) }}</b></div>
          @if (t.autonomos > 0) { <div class="dato"><span>Autónomos<small>De otro régimen; no cuenta para la baja</small></span><b>{{ ars2(t.autonomos) }}</b></div> }
          @if (t.intereses > 0) { <div class="dato"><span>Intereses del Monotributo</span><b>{{ ars2(t.intereses) }}</b></div> }
          @if (t.sin_vencer > 0) { <div class="dato"><span>Cuota que todavía no venció</span><b>{{ ars2(t.sin_vencer) }}</b></div> }
          @if (p.saldo_a_favor != null) { <div class="dato"><span>Saldo a favor</span><b class="t-ok">{{ ars2(p.saldo_a_favor) }}</b></div> }
        </div>
        <fieldset class="d-meses">
          <legend>Elegí los períodos para sumarlos</legend>
          @for (a of anios(); track a.anio) {
            <h3 class="d-anio">{{ a.anio }} <small>{{ textoPeriodos(a) }}</small><b>{{ ars2(a.total) }}</b></h3>
            @for (m of a.meses; track m.periodo) {
              <label class="d-mes">
                <input type="checkbox" [checked]="elegidos().has(m.periodo)" (change)="elegir(m.periodo)" />
                <span class="d-nombre">Mes {{ m.periodo }}@if (m.residual) { <em>saldo ínfimo, no cuenta</em> }</span>
                <b>{{ ars2(m.total) }}</b>
                <small>
                  @for (x of partes(m); track x.nombre; let ultimo = $last) {
                    <span [class.no]="!x.debe"><i aria-hidden="true">{{ x.debe ? '✓' : '–' }}</i> {{ x.nombre }}<span class="sr-only">{{ x.debe ? ': adeudado' : ': sin deuda' }}</span></span>@if (!ultimo) { · }
                  }
                </small>
              </label>
            }
          }
        </fieldset>
        <p class="nota !mt-0">Incluye el componente del monotributo, los aportes jubilatorios, la obra social y, si está en el Monotributo Unificado, Ingresos Brutos. Esta app no genera el VEP.</p>
        <details>
          <summary>Ver detalle por concepto</summary>
          <div class="overflow-x-auto">
            <table class="p-tabla">
              <thead><tr><th scope="col">Período</th><th scope="col">Concepto</th><th scope="col">Capital</th><th scope="col">Intereses</th><th scope="col">Total</th></tr></thead>
              <tbody>
                @for (i of p.composicion_deuda; track i.periodo + i.concepto; let n = $index) {
                  @if (i.periodo.slice(-4) !== p.composicion_deuda[n - 1]?.periodo?.slice(-4)) { <tr class="t-anio"><th scope="rowgroup" colspan="5">{{ i.periodo.slice(-4) }}</th></tr> }
                  <tr><td>{{ i.periodo }}</td><td>{{ i.concepto }}</td><td>{{ ars2(i.capital) }}</td><td>{{ ars2(i.intereses) }}</td><td>{{ ars2(i.total) }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        </details>
      </div>
      @if (elegidos().size) {
        <footer class="dialogo-pie" aria-live="polite"><span class="flex-1">{{ elegidos().size }} {{ elegidos().size === 1 ? 'período elegido' : 'períodos elegidos' }}</span><b>{{ ars2(sumaElegidos()) }}</b></footer>
      }
    </dialog>
  `,
})
export class PagosArca {
  readonly pagos = input.required<DatosPagosArca>();
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  protected readonly ars2 = ars2;
  protected readonly visible = computed(() => hayPagos(this.pagos()));
  protected readonly aviso = computed(() => (this.visible() ? avisoPagos(this.pagos()) : { texto: '', tono: 'info' as const }));
  protected readonly consecutivos = computed(() => (this.visible() ? periodosBaja(this.pagos()) : 0));
  /** «Son 10/2026 y 11/2026»: con muchos, solo las puntas. */
  protected readonly mesesConsecutivos = computed(() => {
    const m = this.visible() ? mesesBaja(this.pagos()).reverse() : [];
    if (!m.length) return '';
    return m.length === 1 ? `Es ${m[0]}` : m.length === 2 ? `Son ${m[0]} y ${m[1]}` : `De ${m[0]} a ${m.at(-1)}`;
  });
  protected readonly cuota = computed(() => detalleCuota(this.pagos()).map((c) => ({ ...c, concepto: c.concepto.replace(/ \(\w+\)$/, '') })));
  protected readonly adeudados = computed(() => periodosAdeudados(this.pagos()));
  protected readonly tipos = computed(() => tiposDeuda(this.meses()));
  protected readonly avance = computed(() => avancePagos(this.pagos()));
  protected readonly fecha = computed(() => (this.visible() ? fechaPagos(this.pagos().actualizada_en) : ''));
  protected readonly debito = computed(() => textoDebito(this.pagos()));
  protected readonly limitar = (n: number) => Math.min(10, n);
  protected readonly meses = computed(() => mesesDeuda(this.pagos()));
  protected readonly anios = computed(() => deudaPorAnio(this.pagos()));
  protected readonly desglose = computed(() => desgloseDeuda(this.pagos()));
  protected readonly textoPeriodos = textoPeriodos;
  protected readonly ayudaPendiente = 'Capital e intereses del año en curso, según CCMA. Lo de años anteriores va aparte; el detalle mes por mes está en «Ver la deuda mes por mes».';
  protected readonly ayudaRiesgo = 'Con 10 períodos consecutivos impagos, ARCA puede dar de baja el Monotributo. Cuenta los períodos seguidos hasta el último vencido que deben capital. No cuentan los que deben solo intereses, los de Autónomos ni las rachas viejas.';
  protected readonly partes = partesDeuda;
  protected readonly elegidos = signal<ReadonlySet<string>>(new Set());
  protected readonly sumaElegidos = computed(() => this.meses().reduce((a, m) => a + (this.elegidos().has(m.periodo) ? m.total : 0), 0));

  protected elegir(periodo: string) {
    this.elegidos.update((antes) => {
      const s = new Set(antes);
      if (!s.delete(periodo)) s.add(periodo);
      return s;
    });
  }

  protected abrir() {
    this.elegidos.set(new Set());
    this.dialogo().nativeElement.showModal();
  }

  protected cerrar() {
    this.dialogo().nativeElement.close();
  }

  /** Un clic afuera del cuadro también lo cierra. */
  protected alFondo(ev: MouseEvent) {
    if (ev.target === this.dialogo().nativeElement) this.cerrar();
  }
}
