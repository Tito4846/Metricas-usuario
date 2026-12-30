import { Component, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { topeProyectado } from '@shared/topes';
import type { AjusteIpc, CategoriasArca } from '@shared/models';
import { ApiService, mensajeDeError } from '../../core/api.service';
import { AvisosService } from '../../core/avisos.service';
import { Icono } from '../../ui/icono';
import { ars2 } from '../../core/formato';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export interface FilaTopes {
  letra: string;
  publicada: number;
  /** null: todavía no hay inflación publicada del semestre. */
  proyectada: number | null;
}

/** El tope de cada categoría: el publicado por ARCA y el ajustado por IPC. */
export const compararTopes = (d: CategoriasArca, ipc: AjusteIpc | null): FilaTopes[] =>
  d.categorias.map((c) => ({ letra: c.letra, publicada: c.ingresosBrutos, proyectada: ipc && topeProyectado(c.ingresosBrutos, ipc) }));

/** Separado por tabulaciones: al pegarlo en Excel cada valor cae en su celda, con $ y decimales. */
export function textoExcel(filas: FilaTopes[]): string {
  const conProyectada = filas.some((f) => f.proyectada != null);
  // Intl pone un espacio duro después del $, y Excel lo tomaría como texto.
  const pesos = (n: number | null) => ars2(n).replace(/\s/g, ' ');
  return [
    ['Categoría', 'Publicada', ...(conProyectada ? ['Proyectada'] : [])],
    ...filas.map((f) => [f.letra, pesos(f.publicada), ...(conProyectada ? [pesos(f.proyectada)] : [])]),
  ].map((f) => f.join('\t')).join('\r\n');
}

/** «Comparar tablas de categorías»: el enlace de la ficha y su ventana. */
@Component({
  selector: 'app-comparar-tablas',
  imports: [Icono],
  styleUrl: './ventana-tabla.css',
  template: `
    <button type="button" class="enlace" (click)="abrir()" aria-haspopup="dialog"><app-icono nombre="tabla" [tam]="16" /> Comparar tablas de categorías</button>

    <dialog #dialogo class="modal" aria-labelledby="t-comparar" (click)="alFondo($event)">
      <header class="dialogo-cab">
        <div class="min-w-0 flex-1">
          <h2 id="t-comparar">Comparar tablas de categorías</h2>
          <p>Tope de ingresos brutos anuales de cada categoría</p>
        </div>
        <button type="button" class="btn-icono" (click)="cerrar()" aria-label="Cerrar"><app-icono nombre="cerrar" [tam]="18" /></button>
      </header>
      <div class="dialogo-cuerpo">
        @if (error() || datos()?.error; as e) {
          <div class="alerta alerta-error" role="alert"><div><strong>No se pudo actualizar desde ARCA.</strong> {{ e }} @if (datos()) { Se muestran los últimos valores leídos. }</div></div>
        }
        @if (datos(); as d) {
          <div class="copiar">
            <button type="button" class="btn btn-secundario btn-sm" (click)="copiar()"><app-icono nombre="copiar" [tam]="15" /> Copiar datos</button>
            <span>Pegalos directo en Excel: cada valor cae en su celda, con $ y decimales.</span>
          </div>
          <div class="marco">
            <table>
              <thead>
                <tr>
                  <th scope="col">Categoría</th>
                  <th scope="col">Publicada<small>{{ d.vigenteDesde ? 'Desde el ' + d.vigenteDesde : 'Vigente' }}</small></th>
                  @if (ipc(); as i) { <th scope="col">Proyectada<small>IPC {{ i.periodo }}</small></th> }
                </tr>
              </thead>
              <tbody>
                @for (f of filas(); track f.letra) {
                  <tr><th scope="row">{{ f.letra }}</th><td>{{ ars2(f.publicada) }}</td>@if (f.proyectada != null) { <td>{{ ars2(f.proyectada) }}</td> }</tr>
                }
              </tbody>
            </table>
          </div>
          @if (ipc(); as i) {
            <p class="nota">Actualización acumulada: <b>+{{ porciento(i.acumulado) }} %</b> (IPC INDEC, {{ i.periodo }})<br />{{ porMes(i) }}<br />Última consulta al INDEC: {{ fecha(i.consultado) }}@if (i.desactualizado) { · ahora no responde }<br />Es una estimación: los topes definitivos los publica ARCA.</p>
          } @else {
            <p class="nota">Todavía no hay inflación publicada de este semestre: por eso no se muestra la proyectada.</p>
          }
        } @else if (!error()) {
          <p class="nota" role="status">Consultando ARCA…</p>
        }
      </div>
    </dialog>
  `,
})
export class CompararTablas {
  readonly ipc = input.required<AjusteIpc | null>();

  private readonly api = inject(ApiService);
  private readonly avisos = inject(AvisosService);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  protected readonly datos = signal<CategoriasArca | null>(null);
  protected readonly error = signal('');
  protected readonly filas = computed(() => {
    const d = this.datos();
    return d ? compararTopes(d, this.ipc()) : [];
  });
  protected readonly ars2 = ars2;
  protected readonly porciento = (n: number) => n.toLocaleString('es-AR', { minimumFractionDigits: 2 });
  /** «Jul 2,1 % · Ago 1,7 %…» */
  protected readonly porMes = (i: AjusteIpc) => i.meses.map((m) => `${MESES[Number(m.mes.slice(5)) - 1]} ${m.porcentaje.toLocaleString('es-AR', { minimumFractionDigits: 1 })} %`).join(' · ');
  protected readonly fecha = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });

  /** La tabla de ARCA se pide recién al abrir la ventana. */
  protected async abrir() {
    this.dialogo().nativeElement.showModal();
    this.error.set('');
    try {
      this.datos.set(await firstValueFrom(this.api.categoriasArca()));
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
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
      await navigator.clipboard.writeText(textoExcel(this.filas()));
      this.cerrar();
      this.avisos.mostrar('ok', 'Ya podés pegar la tabla en Excel.', 'Datos copiados');
    } catch {
      this.cerrar();
      this.avisos.error(new Error('El navegador no dejó copiar los datos. Probá de nuevo.'));
    }
  }
}
