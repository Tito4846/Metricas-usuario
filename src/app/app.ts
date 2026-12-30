import { Component, inject } from '@angular/core';
import { AvisosService } from './core/avisos.service';
import { SesionStore } from './core/sesion.store';
import { Cuentas } from './features/ingreso/cuentas';
import { Ingreso } from './features/ingreso/ingreso';
import { Leyendo } from './features/ingreso/leyendo';
import { MisMetricas } from './features/metricas/mis-metricas';
import { Ayuda } from './ui/ayuda';
import { Confirmacion } from './ui/confirmacion';
import { Icono } from './ui/icono';
import { Logo } from './ui/logo';

@Component({
  imports: [Ayuda, Confirmacion, Cuentas, Icono, Ingreso, Leyendo, Logo, MisMetricas],
  selector: 'app-root',
  templateUrl: './app.html',
  styles: `
    .sin-nav { bottom: calc(var(--abajo) + 0.9rem); }
    .entrada .banda { padding-bottom: 5.5rem; }
    .promesa { max-width: 22rem; margin-top: 2.25rem; font: 750 clamp(1.7rem, 7.6vw, 2.1rem)/1.15 var(--font-titulo); letter-spacing: -0.03em; }
    main { margin-top: -3.5rem; padding: 0 0.9rem calc(var(--abajo) + 2rem); }
    .saber { display: flex; flex-direction: column; gap: 1.1rem; margin: 1.6rem 0 0; padding: 0 1.2rem; list-style: none; font-size: 0.92rem; line-height: 1.45; color: var(--color-suave); }
    .saber li { display: flex; gap: 0.9rem; }
    .saber app-icono { margin-top: 0.1rem; color: var(--color-marca); }
    .saber b { display: block; color: var(--color-texto); }
    .adorno { display: none !important; }
    @media (min-width: 900px) {
      .entrada .banda { position: relative; overflow: hidden; }
      .adorno { display: inline-flex !important; position: absolute; right: -2rem; bottom: -1rem; width: 24rem !important; height: 24rem !important; opacity: 0.1; }
      .entrada { display: grid; grid-template-columns: 1fr 1fr; min-height: 100dvh; }
      .entrada .banda { padding: 2.5rem 3rem; }
      .promesa { max-width: 26rem; margin-top: 22vh; font-size: 3rem; }
      main { display: grid; align-content: center; justify-items: center; margin: 0; padding: 2rem; }
      main > * { width: 27rem; max-width: 100%; }
    }
  `,
})
export class App {
  protected readonly titulo = 'Gestor de Métricas';
  protected readonly sesion = inject(SesionStore);
  protected readonly avisos = inject(AvisosService);

  constructor() {
    void this.sesion.iniciar();
  }
}
