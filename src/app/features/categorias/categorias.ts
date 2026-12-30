import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, mensajeDeError } from '../../core/api.service';
import { Icono } from '../../ui/icono';
import type { CategoriasArca, ReferenciaArca } from '@shared/models';

const ARS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 });

/** La ventana «Montos y categorías vigentes»: la tabla del Monotributo, leída de la página de ARCA. */
@Component({
  selector: 'app-categorias',
  imports: [Icono],
  templateUrl: './categorias.html',
  styleUrl: './categorias.css',
})
export class Categorias {
  /** La categoría de quien mira: se destaca. */
  readonly tuya = input<string | null | undefined>(null);
  readonly cerrar = output<void>();

  private readonly api = inject(ApiService);
  protected readonly datos = signal<CategoriasArca | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');

  /** «$12.009.410,45», sin espacio, como lo escribe ARCA. */
  protected readonly ars = (n: number) => ARS.format(n).replace(/\s/g, '');
  protected readonly fecha = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  /** La vigencia y la consulta van debajo del título. */
  protected readonly bajada = computed(() => {
    const d = this.datos();
    if (!d) return 'Parámetros y valores a abonar del Monotributo, leídos de la página de ARCA.';
    return `${d.vigenteDesde ? `Valores desde el ${d.vigenteDesde}` : 'Valores vigentes'} · Consultado el ${this.fecha(d.consultada)}`;
  });

  /** Las referencias juntas por nota: lo que no empieza con (*) sigue a la anterior. */
  protected readonly notas = computed(() => {
    const notas: ReferenciaArca[][] = [];
    for (const r of this.datos()?.referencias ?? []) {
      if (!notas.length || r.partes[0]?.texto.trim().startsWith('(*')) notas.push([r]);
      else notas.at(-1)!.push(r);
    }
    return notas;
  });

  constructor() {
    void this.cargar();
    // Si la pantalla queda abierta, se vuelve a consultar cada hora.
    const reloj = setInterval(() => void this.cargar(), 60 * 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
  }

  protected async cargar(forzar = false) {
    if (this.cargando()) return;
    this.cargando.set(true);
    try {
      this.datos.set(await firstValueFrom(this.api.categoriasArca(forzar)));
      this.error.set('');
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.cargando.set(false);
    }
  }
}
