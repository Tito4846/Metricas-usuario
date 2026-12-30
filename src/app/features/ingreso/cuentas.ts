import { Component, computed, inject, output, signal } from '@angular/core';
import { avisoPagos, hayPagos } from '@shared/pagos';
import { CuitPipe } from '../../core/cuit';
import { ars, hace } from '../../core/formato';
import { SesionStore, type Cuenta } from '../../core/sesion.store';
import { Icono } from '../../ui/icono';

/** Con más que estas, conviene poder buscar. */
const MUCHAS = 6;
const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Lo que importa de cada una, sin tener que abrirla. */
export function resumenCuenta({ metricas: m }: Pick<Cuenta, 'metricas'>): { texto: string; tono: 'ok' | 'mal' | ''; debe: boolean } {
  const p = m.pagos_arca;
  const debe = !!p && hayPagos(p) && avisoPagos(p).tono !== 'ok';
  const d = m.diferencia_categoria_actual;
  if (m.facturado_12m == null) return { texto: 'Sin métricas leídas', tono: '', debe };
  if (m.categoria_sugerida === 'EXCEDE_K') return { texto: 'Superó el tope del Monotributo', tono: 'mal', debe };
  if (d == null) return { texto: `Facturó ${ars(Math.round(m.facturado_12m))} en 12 meses`, tono: '', debe };
  return d < 0 ? { texto: `Se pasó por ${ars(Math.round(-d))}`, tono: 'mal', debe } : { texto: `Puede facturar ${ars(Math.round(d))}`, tono: 'ok', debe };
}

/** Las cuentas guardadas en el celular: se entra a cada una con un toque. */
@Component({
  selector: 'app-cuentas',
  imports: [CuitPipe, Icono],
  styles: `
    :host { display: block; }
    ul { margin: 0; padding: 0; list-style: none; }
    li { border-bottom: 1px solid var(--color-linea); }
    .cuenta { display: flex; align-items: center; gap: 0.9rem; width: 100%; min-height: 5rem; padding: 0.7rem 0; border: 0; background: none; color: inherit; font: inherit; line-height: 1.35; text-align: left; cursor: pointer; }
    .cuenta:disabled { cursor: default; opacity: 0.6; }
    .letra { display: grid; place-items: center; flex: none; width: 2.9rem; height: 2.9rem; border-radius: 14px; background: var(--color-marca-suave); color: var(--color-marca-fuerte); font: 800 1.3rem/1 var(--font-titulo); }
    [aria-current] .letra { background: var(--color-marca); color: #fff; }
    .quien { flex: 1; min-width: 0; }
    .quien b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .quien span { display: block; font-size: 0.92rem; color: var(--color-suave); }
    .quien small { display: block; font-size: 0.84rem; color: var(--color-tenue); }
    .cuenta > app-icono { color: var(--color-tenue); }
    .agregar { width: 100%; min-height: 4.25rem; gap: 0.9rem; }
    .agregar .letra { background: none; border: 1.5px dashed #8b94a3; color: var(--color-enlace); }
    .input { height: 3rem; margin-bottom: 0.4rem; }
  `,
  template: `
    @if (sesion.cuentas().length > MUCHAS) {
      <input class="input" type="search" placeholder="Buscar por nombre o CUIT" aria-label="Buscar por nombre o CUIT" autocomplete="off" [value]="busca()" (input)="busca.set($any($event.target).value)" />
    }
    <ul>
      @for (c of lista(); track c.perfil.cuit) {
        <li>
          <button type="button" class="cuenta" [disabled]="sesion.ocupado()" [attr.aria-current]="c.actual ? 'true' : null" (click)="elegir(c.perfil.cuit)">
            <span class="letra" aria-hidden="true">{{ c.perfil.categoria || '–' }}</span>
            <span class="quien">
              <b>{{ c.perfil.nombre || (c.perfil.cuit | cuit) }}</b>
              <span [class]="c.tono ? 't-' + c.tono : ''">{{ c.texto }}</span>
              <small>{{ c.debe ? 'Debe pagos · ' : '' }}Leído {{ hace(c.metricas.ultima_actualizacion).toLowerCase() }}</small>
            </span>
            <app-icono [nombre]="c.actual ? 'ok' : 'derecha'" [tam]="20" />
          </button>
        </li>
      } @empty { @if (busca()) { <li class="bajada py-4" role="status">Ninguna cuenta coincide con «{{ busca() }}».</li> } }
    </ul>
    <button type="button" class="btn-link agregar" [disabled]="sesion.ocupado()" (click)="agregar()"><span class="letra"><app-icono nombre="mas" [tam]="20" /></span> {{ sesion.cuentas().length ? 'Agregar otra cuenta' : 'Entrar con otra cuenta' }}</button>
  `,
})
export class Cuentas {
  protected readonly sesion = inject(SesionStore);
  /** Se eligió algo: si está en una ventana, se cierra. */
  readonly listo = output<void>();

  protected readonly MUCHAS = MUCHAS;
  protected readonly hace = hace;
  protected readonly busca = signal('');
  protected readonly lista = computed(() => {
    const q = plano(this.busca().trim());
    const n = q.replace(/\D/g, '');
    return this.sesion.cuentas()
      .filter(({ perfil: p }) => plano(p.nombre).includes(q) || (!!n && p.cuit.includes(n)))
      .map((c) => ({ ...c, ...resumenCuenta(c), actual: c.perfil.cuit === this.sesion.perfil()?.cuit }));
  });

  protected elegir(cuit: string) {
    this.listo.emit();
    void this.sesion.elegir(cuit);
  }

  protected agregar() {
    this.listo.emit();
    void this.sesion.agregar();
  }
}
