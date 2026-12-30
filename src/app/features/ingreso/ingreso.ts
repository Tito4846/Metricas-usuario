import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { cuitValida, formatearCuit, limpiarCuit } from '@shared/cuit';
import { SesionStore } from '../../core/sesion.store';
import { Icono } from '../../ui/icono';

/** Ingreso con CUIT y clave fiscal. Antes de leer nada, pregunta si se pueden guardar. */
@Component({
  selector: 'app-ingreso',
  imports: [Icono],
  styles: `
    :host { display: block; width: 100%; max-width: 27rem; margin: clamp(0.5rem, 6vh, 4rem) auto 0; }
    .permiso { display: flex; flex-direction: column; gap: 0.6rem; margin: 0.9rem 0 0; padding: 0; list-style: none; font-size: 0.92rem; color: var(--color-suave); }
    .permiso li { display: flex; gap: 0.6rem; }
    .permiso app-icono { flex: none; margin-top: 0.15rem; color: var(--color-ok); }
    footer { flex-wrap: wrap; }
  `,
  template: `
    <section class="card" aria-labelledby="t-ingreso">
      <header class="card-cab">
        <div>
          <h2 id="t-ingreso">{{ repite() ? 'Volvé a ingresar tu clave' : 'Ingresá con tu clave fiscal' }}</h2>
          <p>{{ repite() && !sesion.lectura()?.error ? 'La sesión venció: hace falta para actualizar.' : 'Con ella se leen tus métricas de ARCA. Solo se lee: no se factura ni se paga nada.' }}</p>
        </div>
      </header>
      <form class="card-cuerpo flex flex-col gap-4" (submit)="$event.preventDefault(); preguntar()" novalidate autocomplete="off">
        @if (sesion.lectura()?.error; as e) { <div class="alerta alerta-error" role="alert"><div>{{ e }}</div></div> }
        <label class="campo">
          <span class="campo-etiqueta">CUIT</span>
          <input class="input mono" name="cuit" inputmode="numeric" placeholder="20-12345678-9" [value]="cuit()" [readonly]="repite()" (input)="cuit.set($any($event.target).value)"
            (blur)="cuit.set(formatear(cuit()))" [attr.aria-invalid]="intentado() && !cuitBien()" />
          @if (intentado() && !cuitBien()) { <span class="campo-ayuda text-[var(--color-error-texto)]" role="alert">Revisá el CUIT: son 11 números.</span> }
        </label>
        <label class="campo">
          <span class="campo-etiqueta">Clave fiscal</span>
          <span class="input-grupo">
            <!-- No es type="password": así el navegador no la guarda por su cuenta. -->
            <input class="input" [class.clave-oculta]="!verClave()" type="text" name="clave-fiscal" autocomplete="off" autocapitalize="off" spellcheck="false" [value]="clave()" (input)="clave.set($any($event.target).value)"
              [attr.aria-invalid]="intentado() && !clave()" />
            <button type="button" class="btn-icono btn-icono-sm input-accion" (click)="verClave.update((v) => !v)" [attr.aria-pressed]="verClave()" [attr.aria-label]="verClave() ? 'Ocultar clave' : 'Ver clave'">
              <app-icono [nombre]="verClave() ? 'ocultar' : 'ver'" [tam]="16" />
            </button>
          </span>
          @if (intentado() && !clave()) { <span class="campo-ayuda text-[var(--color-error-texto)]" role="alert">Falta la clave fiscal.</span> }
        </label>
        <button type="submit" class="btn btn-primario btn-lg">Ver mis métricas</button>
        @if (repite()) { <button type="button" class="btn btn-fantasma" (click)="sesion.olvidar()">Usar otro CUIT</button> }
      </form>
    </section>

    <dialog #dialogo class="modal confirmacion" aria-labelledby="t-permiso">
      <div class="confirmacion-texto">
        <h2 id="t-permiso">¿Guardamos tus datos en este celular?</h2>
        <ul class="permiso">
          <li><app-icono nombre="okCirculo" [tam]="17" /><span>Se guardan tu CUIT, tu clave fiscal y tus métricas, así no tenés que ingresarlos cada vez.</span></li>
          <li><app-icono nombre="candado" [tam]="17" /><span>La clave queda cifrada: la llave está en el Keystore de este celular.</span></li>
          <li><app-icono nombre="borrar" [tam]="17" /><span>Los podés borrar cuando quieras con «Borrar mis datos».</span></li>
        </ul>
        <p>Si no los guardás, se usan solo hasta que cierres la app. En ningún caso quedan guardados en el servidor.</p>
      </div>
      <footer class="dialogo-pie">
        <button type="button" class="btn btn-secundario" (click)="entrar(false)">No guardar</button>
        <button type="button" class="btn btn-primario" (click)="entrar(true)">Sí, guardar</button>
      </footer>
    </dialog>
  `,
})
export class Ingreso {
  protected readonly sesion = inject(SesionStore);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  protected readonly formatear = formatearCuit;
  /** Ya estaba: venció la sesión o ARCA rechazó su clave. */
  protected readonly repite = computed(() => !!this.sesion.perfil());
  protected readonly cuit = signal(formatearCuit(this.sesion.perfil()?.cuit ?? this.sesion.cuitEscrito));
  protected readonly clave = signal('');
  protected readonly verClave = signal(false);
  protected readonly intentado = signal(false);
  protected readonly cuitBien = computed(() => cuitValida(limpiarCuit(this.cuit())));

  protected preguntar() {
    this.intentado.set(true);
    if (!this.cuitBien() || !this.clave()) return;
    if (this.sesion.puedeGuardar && !this.repite()) this.dialogo().nativeElement.showModal();
    // A quien ya está adentro no se le vuelve a preguntar.
    else void this.entrar(this.repite() && this.sesion.guardado());
  }

  protected async entrar(guardar: boolean) {
    this.dialogo().nativeElement.close();
    await this.sesion.entrar(limpiarCuit(this.cuit()), this.clave(), guardar);
  }
}
