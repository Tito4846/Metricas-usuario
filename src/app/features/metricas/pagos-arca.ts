import { Component, ElementRef, computed, input, signal, viewChild } from '@angular/core';
import { avancePagos, avisoPagos, desgloseDeuda, detalleCuota, deudaPorAnio, fechaPagos, hayPagos, mesesBaja, mesesDeuda, partesDeuda, periodosAdeudados, periodosBaja, textoDebito, textoPeriodos, tiposDeuda } from '@shared/pagos';
import type { DatosPagosArca } from '@shared/models';
import { Icono } from '../../ui/icono';
import { ars2 } from '../../core/formato';

/** Tarjeta «Pagos ARCA»: lo adeudado según CCMA, la cuota vigente y el detalle de la deuda. */
@Component({
  selector: 'app-pagos-arca',
  imports: [Icono],
  styleUrl: './metricas.css',
  styles: `
    :host { display: contents; }
    dialog.modal { width: min(calc(0.94 * var(--ancho)), 680px); max-width: none; }
    .p-acciones { margin-top: 14px; }
    .g-info { width: 16px; height: 16px; margin-left: 4px; font-size: 11px; vertical-align: 1px; }
    .p-riesgo { margin: 0 0 8px; font-size: 13px; font-weight: 600; color: var(--m-medio); }
    .m-nota small { white-space: nowrap; }
    .p-cuales { display: block; margin-top: 1px; font-size: 12.5px; color: var(--m-suave); }
    .m-fila small { display: block; margin-top: 1px; font-size: 12.5px; color: var(--m-suave); }
    .p-anteriores { flex-wrap: wrap; row-gap: 0; }
    .p-anteriores > span { flex: 1; }
    .p-anteriores > small { display: flex; flex: 0 0 100%; justify-content: space-between; gap: 12px; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .p-tabla { width: 100%; border-collapse: collapse; font-size: 13.5px; color: #4b4f58; }
    .p-tabla th, .p-tabla td { padding: 8px 10px; border-bottom: 1px solid #eceef2; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .p-tabla th { font-size: 12px; font-weight: 600; color: #6b6f78; }
    .p-tabla th:nth-child(-n + 2), .p-tabla td:nth-child(-n + 2) { text-align: left; }
    .p-tabla td:last-child { font-weight: 600; color: #1f2128; }
    dialog.modal[open] { display: flex; flex-direction: column; overflow: hidden; }
    .dialogo-cuerpo { gap: 10px; min-height: 0; }
    .d-nota { font-size: 13px; line-height: 1.5; color: #7a7e87; }
    .d-dato { font-size: 14.5px; color: #3d4048; }
    .d-dato b { font-weight: 600; }
    .d-tipos { margin: 2px 0 0; border: 1px solid #eceef2; border-radius: 8px; }
    .d-tipos > div { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 7px 12px; font-size: 14px; color: #3d4048; }
    .d-tipos > div + div { border-top: 1px solid #eceef2; }
    .d-tipos small { display: block; font-size: 12.5px; color: #6b6f78; }
    .d-tipos dd { flex: none; margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }
    .d-nombre em { margin-left: 6px; font-size: 12.5px; font-style: normal; color: #6b6f78; }
    .d-linea { border-top: 1px solid #e3e5ea; margin: 4px 0; }
    .d-meses { margin: 8px 0 0; padding: 4px 18px 6px; border: 1px solid #e0e2e8; border-radius: 12px; min-width: 0; }
    .d-meses legend { padding: 0 6px; font-size: 15px; font-weight: 600; color: #2d2f36; }
    .d-anio { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; margin: 10px 0 0; padding: 7px 10px; border-radius: 6px; background: #f3f4f6; font-size: 14px; font-weight: 700; color: #2d2f36; }
    .d-anio small { flex: 1; font-size: 12.5px; font-weight: 400; color: #6b6f78; }
    .d-anio b { font-variant-numeric: tabular-nums; }
    .p-tabla .t-anio th { padding-top: 12px; text-align: left; font-size: 13px; font-weight: 700; color: #2d2f36; background: #f3f4f6; }
    .d-mes { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 5px 12px; padding: 14px 0; cursor: pointer; border-bottom: 1px solid #eceef2; font-size: 15px; color: #1f2128; }
    .d-mes:last-child { border-bottom: 0; }
    .d-mes input { width: 18px; height: 18px; accent-color: #2f2f9e; }
    .d-mes b { font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .d-mes small { grid-column: 2 / -1; font-size: 12.5px; color: #6b6f78; }
    .d-mes small i { font-style: normal; font-weight: 700; color: #14915f; }
    .d-mes small .no, .d-mes small .no i { color: #767a84; }
    .d-detalle summary { cursor: pointer; padding: 6px 0; font-size: 13.5px; font-weight: 600; color: #3d4048; }
  `,
  template: `
    @let p = pagos();
    <article class="m-card alta" [class.ambar]="aviso().tono === 'ambar'" [class.roja]="aviso().tono === 'mal'">
      <h2 class="m-h2">Pagos ARCA</h2>
      <p class="m-bajada">Según CCMA y Portal Monotributo</p>
      @if (visible()) {
        <span class="m-chip mb-3.5" [class]="aviso().tono">{{ aviso().texto }}</span>
        <p class="p-riesgo">Riesgo de baja automática <span class="g-info" tabindex="0" role="note" [attr.aria-label]="ayudaRiesgo" [title]="ayudaRiesgo">i</span></p>
        <div class="m-barra" role="progressbar" aria-label="Riesgo de baja automática: períodos adeudados consecutivos" aria-valuemin="0" aria-valuemax="10" [attr.aria-valuenow]="limitar(consecutivos())">
          <i [class]="aviso().tono === 'mal' ? 'm-rojo' : aviso().tono === 'ambar' ? 'm-ambar' : 'm-verde'" [style.width.%]="avance()"></i>
        </div>
        <div class="m-escala" aria-hidden="true"><span>0</span><span>10</span></div>
        <p class="m-nota">Períodos adeudados consecutivos: <b>{{ consecutivos() }}</b>@if (adeudados()) { <small>&ngsp;· {{ adeudados() }} en total</small> }@if (mesesConsecutivos(); as x) { <span class="p-cuales">{{ x }}</span> }</p>
        <div class="m-linea"></div>
        @let d = desglose();
        <div class="m-fila"><span><b>Deuda total</b><small>Todo lo que debés según CCMA</small></span><b [class]="p.pendiente_pago > 0 ? 'm-rojo-t' : 'm-verde-t'">{{ ars2(p.pendiente_pago) }}</b></div>
        <div class="m-fila"><span>Pendiente de este año <span class="g-info" tabindex="0" role="note" [attr.aria-label]="ayudaPendiente" [title]="ayudaPendiente">i</span><small>{{ d.actual.detalle }}</small></span><b [class]="d.actual.total > 0 ? 'm-rojo-t' : 'm-verde-t'">{{ ars2(d.actual.total) }}</b></div>
        @if (d.anteriores; as a) { <div class="m-fila p-anteriores"><span>Períodos anteriores<small>{{ a.detalle }}</small></span><b class="m-rojo-t">{{ ars2(a.total) }}</b>
          @for (c of a.conceptos; track c.nombre) { <small><span>{{ c.nombre }}</span>@if (a.conceptos.length > 1) { <span>{{ ars2(c.total) }}</span> }</small> }
        </div> }
        @if (p.cuota_mensual) { <div class="m-fila p-anteriores"><span>Cuota mensual{{ p.categoria_vigente ? ' cat. ' + p.categoria_vigente : '' }}</span><b>{{ ars2(p.cuota_mensual) }}</b>
          @for (c of cuota(); track c.concepto) { <small><span>{{ c.concepto }}</span><span>{{ ars2(c.importe) }}</span></small> }
        </div> }
        <div class="m-fila"><span>Débito automático</span><b>{{ debito() }}</b></div>
        <div class="m-fila"><span>Actualizada</span><b>{{ fecha() }}</b></div>
        @if (p.estado !== 'ok') { <p class="m-msg">No se pudo actualizar: {{ p.mensaje_estado }} Se muestra lo último que se leyó bien.</p> }
        @if (p.composicion_deuda.length) {
          <button type="button" class="btn btn-secundario btn-sm p-acciones" (click)="abrir()" aria-haspopup="dialog">Composición deuda</button>
        }
      } @else {
        <span class="m-chip info mb-3.5">Sin datos de pagos</span>
        <p class="m-nota">{{ p.mensaje_estado }}</p>
      }
    </article>

    <dialog #dialogo class="modal" aria-labelledby="t-composicion" (click)="alFondo($event)">
      <header class="dialogo-cab">
        <div class="min-w-0 flex-1">
          <h2 id="t-composicion">Composición de la deuda con ARCA</h2>
          <p>Actualizada: {{ fecha() }}</p>
        </div>
        <button type="button" class="btn-icono" (click)="cerrar()" aria-label="Cerrar"><app-icono nombre="cerrar" [tam]="18" /></button>
      </header>
      <div class="dialogo-cuerpo">
        <p class="d-nota">Incluye el componente del monotributo, los aportes jubilatorios, la obra social y, si está en el Monotributo Unificado, Ingresos Brutos. Esta app no genera el VEP.</p>
        @if (p.saldo_a_favor != null) { <p class="d-dato"><b>Saldo a favor:</b>&ngsp;<span class="m-verde-t">{{ ars2(p.saldo_a_favor) }}</span></p> }
        <div class="d-linea"></div>
        <p class="d-dato"><b>Deuda total CCMA:</b>&ngsp;<b class="m-rojo-t">{{ ars2(p.pendiente_pago) }}</b></p>
        <p class="d-dato"><b>Períodos adeudados:</b> {{ adeudados() }}</p>
        @let t = tipos();
        <dl class="d-tipos">
          <div><dt>Cuotas de Monotributo impagas<small>Son las que cuentan para la baja automática</small></dt><dd [class]="t.cuotas > 0 ? 'm-rojo-t' : 'm-verde-t'">{{ ars2(t.cuotas) }}</dd></div>
          @if (t.autonomos > 0) { <div><dt>Autónomos<small>De otro régimen; no cuenta para la baja del Monotributo</small></dt><dd>{{ ars2(t.autonomos) }}</dd></div> }
          @if (t.intereses > 0) { <div><dt>Intereses del Monotributo</dt><dd>{{ ars2(t.intereses) }}</dd></div> }
          @if (t.sin_vencer > 0) { <div><dt>Cuota que todavía no venció</dt><dd>{{ ars2(t.sin_vencer) }}</dd></div> }
        </dl>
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
        <details class="d-detalle">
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
  protected readonly ayudaPendiente = 'Capital e intereses del año en curso, según CCMA. Lo de años anteriores va aparte; el detalle mes por mes está en «Composición deuda».';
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
