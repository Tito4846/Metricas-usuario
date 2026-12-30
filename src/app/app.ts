import { Component, computed, inject, signal } from '@angular/core';
import { AvisosService } from './core/avisos.service';
import { ConexionService } from './core/conexion.service';
import { SesionStore } from './core/sesion.store';
import { Ingreso } from './features/ingreso/ingreso';
import { Leyendo } from './features/ingreso/leyendo';
import { Vincular } from './features/ingreso/vincular';
import { MisMetricas } from './features/metricas/mis-metricas';
import { Ayuda } from './ui/ayuda';
import { Confirmacion } from './ui/confirmacion';
import { Icono } from './ui/icono';

@Component({
  imports: [Ayuda, Confirmacion, Icono, Ingreso, Leyendo, MisMetricas, Vincular],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  protected readonly titulo = 'Gestor de Métricas';
  protected readonly enCelular = inject(ConexionService).enCelular;
  /** Solo en el celular: todavía no se sabe con qué PC hablar, o se quiere cambiar. */
  protected readonly vinculando = signal(this.enCelular && !inject(ConexionService).pc());
  protected readonly sesion = inject(SesionStore);
  protected readonly avisos = inject(AvisosService);
  /** Sin clave no hay con qué leer: se pide, también si ARCA rechazó la que estaba. */
  protected readonly pideClave = computed(() => !this.sesion.leyendo() && !this.sesion.perfil()?.tieneClave);

  constructor() {
    if (!this.vinculando()) void this.sesion.iniciar();
  }

  protected vinculado() {
    this.vinculando.set(false);
    void this.sesion.iniciar();
  }
}
