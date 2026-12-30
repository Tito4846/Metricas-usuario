import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { AvisosService } from '../core/services/avisos.service';

/** La pregunta de confirmación, con el estilo de la app en lugar del cartel del navegador. */
@Component({
  selector: 'app-confirmacion',
  template: `
    <dialog #dialogo class="modal confirmacion" role="alertdialog" aria-labelledby="t-confirmacion" aria-describedby="d-confirmacion" (close)="alCerrar()">
      @if (avisos.pregunta(); as p) {
        <div class="confirmacion-texto">
          <h2 id="t-confirmacion">{{ p.titulo }}</h2>
          <p id="d-confirmacion">{{ p.detalle }}</p>
        </div>
        <footer class="dialogo-pie">
          <button type="button" class="btn btn-secundario" (click)="avisos.responder(false)">Volver</button>
          <button type="button" class="btn" [class]="p.peligro ? 'btn-peligro-solido' : 'btn-primario'" (click)="avisos.responder(true)">{{ p.boton }}</button>
        </footer>
      }
    </dialog>
  `,
})
export class Confirmacion {
  protected readonly avisos = inject(AvisosService);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  /** Con Escape. El aviso de cierre llega tarde: si ya se abrió otra pregunta, no es para esa. */
  protected alCerrar() {
    if (!this.dialogo().nativeElement.open) this.avisos.responder(false);
  }

  constructor() {
    effect(() => {
      const d = this.dialogo().nativeElement;
      if (this.avisos.pregunta()) {
        if (!d.open) d.showModal();
      } else if (d.open) d.close();
    });
  }
}
