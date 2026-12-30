import { Component, computed, inject, output, signal } from '@angular/core';
import { codigoValido, mostrarCodigo } from '@shared/canal';
import { ConexionService } from '../../core/conexion.service';

/** Solo en el celular: con qué PC se conecta. Se hace una vez. */
@Component({
  selector: 'app-vincular',
  styles: `:host { display: block; width: 100%; max-width: 27rem; margin: 0 auto; }`,
  template: `
    <section class="card" aria-labelledby="t-vincular">
      <header class="card-cab">
        <div>
          <h2 id="t-vincular">Conectá la app con tu PC</h2>
          <p>Tu PC es la que lee ARCA. Ejecutá ahí «npm run celular» y copiá los datos que muestra.</p>
        </div>
      </header>
      <form class="card-cuerpo flex flex-col gap-4" (submit)="$event.preventDefault(); vincular()" novalidate autocomplete="off">
        <label class="campo">
          <span class="campo-etiqueta">Dirección</span>
          <input class="input mono" name="direccion" inputmode="decimal" placeholder="192.168.0.15" [value]="direccion()" (input)="direccion.set($any($event.target).value.trim())" [attr.aria-invalid]="intentado() && !direccionBien()" />
          @if (intentado() && !direccionBien()) { <span class="campo-ayuda text-[var(--color-error-texto)]" role="alert">Revisá la dirección: son cuatro números separados por puntos.</span> }
        </label>
        <label class="campo">
          <span class="campo-etiqueta">Código</span>
          <input class="input mono" name="codigo" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" [value]="codigo()" (input)="codigo.set($any($event.target).value)" (blur)="codigo.set(mostrar(codigo()))" [attr.aria-invalid]="intentado() && !codigoBien()" />
          @if (intentado() && !codigoBien()) { <span class="campo-ayuda text-[var(--color-error-texto)]" role="alert">Revisá el código: son 16 letras y números.</span> }
        </label>
        <button type="submit" class="btn btn-primario btn-lg">Conectar</button>
      </form>
    </section>
  `,
})
export class Vincular {
  private readonly conexion = inject(ConexionService);
  readonly listo = output();

  protected readonly mostrar = mostrarCodigo;
  protected readonly direccion = signal(this.conexion.pc()?.direccion ?? '');
  protected readonly codigo = signal(this.conexion.pc()?.codigo ?? '');
  protected readonly intentado = signal(false);
  protected readonly direccionBien = computed(() => {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(:\d{1,5})?$/.exec(this.direccion());
    return !!m && m.slice(1, 5).every((n) => Number(n) < 256);
  });
  protected readonly codigoBien = computed(() => codigoValido(this.codigo()));

  protected vincular() {
    this.intentado.set(true);
    if (!this.direccionBien() || !this.codigoBien()) return;
    this.conexion.vincular(this.direccion(), mostrarCodigo(this.codigo()));
    this.listo.emit();
  }
}
