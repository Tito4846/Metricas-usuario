import { Component, ElementRef, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { cuitValida, formatearCuit, limpiarCuit } from '@shared/cuit';
import { SesionStore } from '../../core/sesion.store';
import { Icono } from '../../ui/icono';

/** Ingreso con CUIT y clave fiscal. Antes de leer nada, pregunta si se pueden guardar. */
@Component({
  selector: 'app-ingreso',
  imports: [Icono],
  styles: `
    :host { display: block; }
    form { display: flex; flex-direction: column; gap: 1.1rem; margin-top: 1.25rem; }
    .permiso { display: flex; flex-direction: column; gap: 0.9rem; margin: 1.1rem 0 0; padding: 0; list-style: none; line-height: 1.45; }
    .permiso li { display: flex; gap: 0.8rem; }
    .permiso app-icono { margin-top: 0.1rem; }
    .dialogo-pie { flex-direction: column-reverse; }
    .dialogo-pie .btn { width: 100%; flex: none; }
  `,
  template: `
    <section class="card" aria-labelledby="t-ingreso">
      <h2 id="t-ingreso" class="titulo">{{ repite() ? 'Volvé a ingresar tu clave' : hayOtras() ? 'Agregá otra cuenta' : 'Ingresá con tu clave fiscal' }}</h2>
      <p class="bajada">{{ repite() ? (sesion.lectura()?.error ? '' : 'La sesión venció: hace falta para actualizar.') : hayOtras() ? 'La tuya o la de alguien que te dio permiso para manejarla.' : 'Se usa para leer tus datos de ARCA. No se factura ni se paga nada.' }}</p>
      <form (submit)="$event.preventDefault(); preguntar()" novalidate autocomplete="off">
        @if (sesion.lectura()?.error; as e) { <div class="alerta alerta-error" role="alert">{{ e }}</div> }
        <label class="campo">
          <span class="campo-etiqueta">CUIT</span>
          <input class="input" name="cuit" inputmode="numeric" placeholder="20-12345678-9" [value]="cuit()" [readonly]="repite()" (input)="cuit.set($any($event.target).value)"
            (blur)="cuit.set(formatear(cuit()))" [attr.aria-invalid]="intentado() && !cuitBien()" />
          @if (intentado() && !cuitBien()) { <span class="campo-ayuda" role="alert">Revisá el CUIT: son 11 números.</span> }
        </label>
        <label class="campo">
          <span class="campo-etiqueta">Clave fiscal</span>
          <span class="input-grupo">
            <!-- No es type="password": así el navegador no la guarda por su cuenta. -->
            <input class="input" [class.clave-oculta]="!verClave()" type="text" name="clave-fiscal" autocomplete="off" autocapitalize="off" spellcheck="false" [value]="clave()" (input)="clave.set($any($event.target).value)"
              [attr.aria-invalid]="intentado() && !clave()" />
            <button type="button" class="btn-icono input-accion" (click)="verClave.update((v) => !v)" [attr.aria-pressed]="verClave()" [attr.aria-label]="verClave() ? 'Ocultar clave' : 'Ver clave'">
              <app-icono [nombre]="verClave() ? 'ocultar' : 'ver'" [tam]="20" />
            </button>
          </span>
          @if (intentado() && !clave()) { <span class="campo-ayuda" role="alert">Falta la clave fiscal.</span> }
        </label>
        <button type="submit" class="btn btn-primario btn-lg" [disabled]="sesion.ocupado()">{{ sesion.ocupado() ? 'Entrando…' : 'Ver mis métricas' }}</button>
        @if (hayOtras()) { <button type="button" class="btn btn-fantasma" [disabled]="sesion.ocupado()" (click)="sesion.verCuentas()">Volver a las cuentas</button> }
        @else if (repite()) { <button type="button" class="btn btn-fantasma" [disabled]="sesion.ocupado()" (click)="sesion.agregar()">Usar otro CUIT</button> }
      </form>
    </section>

    <dialog #dialogo class="modal confirmacion" aria-labelledby="t-permiso">
      <div class="confirmacion-texto">
        <h2 id="t-permiso">¿Guardamos esta cuenta en el celular?</h2>
        <ul class="permiso">
          <li><app-icono nombre="okCirculo" [tam]="21" /><span>Se guardan el CUIT, la clave fiscal y las métricas, así entrás con un toque.</span></li>
          <li><app-icono nombre="candado" [tam]="21" /><span>La clave queda cifrada: la llave está en el Keystore de este celular.</span></li>
          <li><app-icono nombre="borrar" [tam]="21" /><span>La podés borrar cuando quieras, en «Cuenta».</span></li>
        </ul>
        <p class="nota">Si no la guardás, se usa solo hasta que cierres la app. En ningún caso queda guardada en el servidor.</p>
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
  /** Hay a dónde volver: otra cuenta guardada. */
  protected readonly hayOtras = computed(() => this.sesion.cuentas().some((c) => c.perfil.cuit !== this.sesion.perfil()?.cuit));
  /** La que se está mirando: si se pasa a otra con esto abierto, se empieza de cero. */
  private readonly actual = computed(() => this.sesion.perfil()?.cuit);
  protected readonly cuit = linkedSignal(() => formatearCuit(this.actual() ?? this.sesion.cuitEscrito));
  protected readonly clave = linkedSignal({ source: this.actual, computation: () => '' });
  protected readonly verClave = signal(false);
  protected readonly intentado = signal(false);
  protected readonly cuitBien = computed(() => cuitValida(limpiarCuit(this.cuit())));

  protected preguntar() {
    this.intentado.set(true);
    if (!this.cuitBien() || !this.clave()) return;
    const guardada = this.sesion.yaGuardada(limpiarCuit(this.cuit()));
    if (this.sesion.puedeGuardar && !this.repite() && !guardada) this.dialogo().nativeElement.showModal();
    // A quien ya está adentro no se le vuelve a preguntar.
    else void this.entrar(guardada || (this.repite() && this.sesion.guardado()));
  }

  protected async entrar(guardar: boolean) {
    this.dialogo().nativeElement.close();
    await this.sesion.entrar(limpiarCuit(this.cuit()), this.clave(), guardar);
  }
}
