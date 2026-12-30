import { Component, ElementRef, computed, inject, input, viewChild } from '@angular/core';
import type { MesFacturado } from '@shared/models';
import { AvisosService } from '../../core/avisos.service';
import { Icono } from '../../ui/icono';
import { ars2 } from '../../core/formato';

export interface FilaMensual {
  clave: string;
  mes: string;
  emitida: number;
  personal: number;
  actividad: number;
}

/** Los valores reales de cada mes, aunque sean negativos. */
export const filasMensuales = (meses: MesFacturado[]): FilaMensual[] =>
  meses.map((m) => ({ clave: m.mes, mes: m.etiqueta, emitida: m.ingresos, personal: m.gastos - (m.gastos_actividad ?? 0), actividad: m.gastos_actividad ?? 0 }));

const sumar = (filas: FilaMensual[]): FilaMensual => {
  const suma = (c: 'emitida' | 'personal' | 'actividad') => Math.round(filas.reduce((a, f) => a + f[c], 0) * 100) / 100;
  return { clave: 'total', mes: 'Total', emitida: suma('emitida'), personal: suma('personal'), actividad: suma('actividad') };
};

/** Separado por tabulaciones: al pegarlo en Excel cada valor cae en su celda. */
export function textoMensual(filas: FilaMensual[], conGastos: boolean): string {
  // Intl pone un espacio duro después del $, y Excel lo tomaría como texto.
  const pesos = (n: number) => ars2(n).replace(/\s/g, ' ');
  return [
    ['Mes', 'Emitida', ...(conGastos ? ['Personal', 'Actividad'] : [])],
    ...[...filas, sumar(filas)].map((f) => [f.mes, pesos(f.emitida), ...(conGastos ? [pesos(f.personal), pesos(f.actividad)] : [])]),
  ].map((f) => f.join('\t')).join('\r\n');
}

/** «Ver valores mensuales»: el enlace del gráfico y su ventana, igual que «Comparar tablas de categorías». */
@Component({
  selector: 'app-valores-mensuales',
  imports: [Icono],
  styleUrl: './ventana-tabla.css',
  styles: ':host { margin: 4px 0 8px; text-align: center; } dialog.modal { width: min(44rem, calc(var(--ancho) - 2rem)); } td, tfoot th, tbody th { padding-block: 6px; }',
  template: `
    <button type="button" class="enlace" (click)="abrir()" aria-haspopup="dialog"><app-icono nombre="tabla" [tam]="16" /> Ver valores mensuales</button>

    <dialog #dialogo class="modal" aria-labelledby="t-mensuales" (click)="alFondo($event)">
      <header class="dialogo-cab">
        <div class="min-w-0 flex-1 text-left">
          <h2 id="t-mensuales">Valores mensuales</h2>
          <p>{{ detalle() }}</p>
        </div>
        <button type="button" class="btn-icono" (click)="cerrar()" aria-label="Cerrar"><app-icono nombre="cerrar" [tam]="18" /></button>
      </header>
      <div class="dialogo-cuerpo">
        <div class="copiar text-left">
          <button type="button" class="btn btn-secundario btn-sm" (click)="copiar()"><app-icono nombre="copiar" [tam]="15" /> Copiar datos</button>
          <span>Pegalos directo en Excel: cada valor cae en su celda, con $ y decimales.</span>
        </div>
        <div class="marco">
          <table>
            <thead>
              <tr><th scope="col">Mes</th><th scope="col">Emitida<small>Ingresos</small></th>@if (conGastos()) { <th scope="col">Personal<small>Gastos</small></th><th scope="col">Actividad<small>Gastos</small></th> }</tr>
            </thead>
            <tbody>
              @for (f of filas(); track f.clave) {
                <tr><th scope="row">{{ f.mes }}</th><td>{{ ars2(f.emitida) }}</td>@if (conGastos()) { <td>{{ ars2(f.personal) }}</td><td>{{ ars2(f.actividad) }}</td> }</tr>
              }
            </tbody>
            @let t = total();
            <tfoot>
              <tr><th scope="row">{{ t.mes }}</th><td>{{ ars2(t.emitida) }}</td>@if (conGastos()) { <td>{{ ars2(t.personal) }}</td><td>{{ ars2(t.actividad) }}</td> }</tr>
            </tfoot>
          </table>
        </div>
        <p class="nota">Según Mis Comprobantes de ARCA. Las notas de crédito restan.</p>
      </div>
    </dialog>
  `,
})
export class ValoresMensuales {
  readonly meses = input.required<MesFacturado[]>();
  readonly conGastos = input(false);
  /** Qué período y qué vista son: «Anual · Por fecha». */
  readonly detalle = input('');

  private readonly avisos = inject(AvisosService);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  protected readonly filas = computed(() => filasMensuales(this.meses()));
  protected readonly total = computed(() => sumar(this.filas()));
  protected readonly ars2 = ars2;

  protected abrir() {
    this.dialogo().nativeElement.showModal();
  }

  protected cerrar() {
    this.dialogo().nativeElement.close();
  }

  /** Un clic afuera del cuadro también lo cierra. */
  protected alFondo(ev: MouseEvent) {
    if (ev.target === this.dialogo().nativeElement) this.cerrar();
  }

  protected async copiar() {
    // Los avisos quedan detrás de la ventana: se cierra para que se vean.
    try {
      await navigator.clipboard.writeText(textoMensual(this.filas(), this.conGastos()));
      this.cerrar();
      this.avisos.mostrar('ok', 'Ya podés pegar la tabla en Excel.', 'Datos copiados');
    } catch {
      this.cerrar();
      this.avisos.error(new Error('El navegador no dejó copiar los datos. Probá de nuevo.'));
    }
  }
}
