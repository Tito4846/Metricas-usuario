import { Component, inject } from '@angular/core';
import { AvisosService } from './core/avisos.service';
import { SesionStore } from './core/sesion.store';
import { Ingreso } from './features/ingreso/ingreso';
import { Leyendo } from './features/ingreso/leyendo';
import { MisMetricas } from './features/metricas/mis-metricas';
import { Ayuda } from './ui/ayuda';
import { Confirmacion } from './ui/confirmacion';
import { Icono } from './ui/icono';

@Component({
  imports: [Ayuda, Confirmacion, Icono, Ingreso, Leyendo, MisMetricas],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  protected readonly titulo = 'Gestor de Métricas';
  protected readonly sesion = inject(SesionStore);
  protected readonly avisos = inject(AvisosService);

  constructor() {
    void this.sesion.iniciar();
  }
}
