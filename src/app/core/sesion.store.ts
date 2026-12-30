import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { fusionar, type Conocido, type EstadoLectura, type Perfil, type PeriodosLeidos, type Resultado } from '@shared/gestor';
import type { AjusteIpc, CategoriaArca, MetricasCliente } from '@shared/models';
import { ApiService, SIN_SERVIDOR } from './api.service';
import { AvisosService } from './avisos.service';
import { cofre, type Guardado } from './cofre';

const CADA = 1500;
/** Una lectura más vieja que esto ya no alcanza para decir el riesgo. */
const DIAS_LECTURA_RECIENTE = 30;

const vencio = (e: unknown) => e instanceof HttpErrorResponse && e.status === 401;

/**
 * Quién usa la app, sus métricas y cómo va la lectura. Al abrir se muestra lo guardado en el celular;
 * para actualizar se usa el token y, si vencio, la clave guardada o la que se vuelva a ingresar.
 */
@Injectable({ providedIn: 'root' })
export class SesionStore {
  private readonly api = inject(ApiService);
  private readonly avisos = inject(AvisosService);

  readonly listo = signal(false);
  readonly puedeGuardar = cofre.disponible;
  readonly perfil = signal<Perfil | null>(null);
  /** Dio permiso: sus datos están en el celular. Si no, solo en la memoria hasta cerrar la app. */
  readonly guardado = signal(false);
  readonly metricas = signal<MetricasCliente | null>(null);
  readonly ipc = signal<AjusteIpc | null>(null);
  /** Montos vigentes de ARCA; vacía si no se pudieron leer: esos cuadros no salen. */
  readonly tabla = signal<CategoriaArca[]>([]);
  private periodos: PeriodosLeidos = {};

  readonly lectura = signal<EstadoLectura | null>(null);
  readonly leyendo = computed(() => this.lectura()?.estado === 'leyendo');
  readonly pideClave = signal(false);
  /** Se cortó internet mientras se leía: se sigue intentando. */
  readonly sinConexion = signal(false);
  /** El último que se escribió: si ARCA rechaza la clave, no hay que volver a ponerlo. */
  cuitEscrito = '';

  /** La clave de esta lectura, a la espera de que ARCA la acepte. Solo si hay permiso para guardarla. */
  private porGuardar: string | null = null;
  private reloj?: ReturnType<typeof setTimeout>;

  async iniciar() {
    const g = await cofre.leer().catch(() => null);
    if (g) {
      this.guardado.set(true);
      this.mostrar(g);
      this.pideClave.set(!g.clave);
    } else this.pideClave.set(true);
    this.listo.set(true);
  }

  async entrar(cuit: string, clave: string, guardar: boolean) {
    this.cuitEscrito = cuit;
    this.guardado.set(guardar);
    this.porGuardar = guardar ? clave : null;
    if (SIN_SERVIDOR) return this.avisos.mostrar('error', 'Esta versión de la app no tiene configurado el servidor que lee ARCA.', 'Falta el servidor');
    try {
      const r = await firstValueFrom(this.api.entrar({ cuit, clave, ...this.conocido() }));
      this.api.usarToken(r.token);
      this.empezar(r.lectura);
    } catch (e) {
      this.porGuardar = null;
      this.avisos.error(e);
    }
  }

  async actualizar() {
    if (!this.api.conToken) return this.reingresar();
    try {
      this.empezar((await firstValueFrom(this.api.actualizar(this.conocido()))).lectura);
    } catch (e) {
      if (vencio(e)) await this.reingresar();
      else this.avisos.error(e);
    }
  }

  async cancelar() {
    this.parar();
    this.lectura.set(null);
    this.porGuardar = null;
    if (!this.perfil()) this.pideClave.set(true);
    await this.cerrarVisita();
  }

  async olvidar() {
    const guardado = this.guardado();
    const si = await this.avisos.confirmar(guardado
      ? { titulo: '¿Borrar tus datos?', detalle: 'Se borran de este celular tu CUIT, tu clave fiscal y tus métricas. En ARCA no cambia nada.', boton: 'Borrar', peligro: true }
      : { titulo: '¿Salir?', detalle: 'No guardaste tus datos: para volver a ver tus métricas vas a tener que ingresar de nuevo.', boton: 'Salir' });
    if (!si) return;
    try {
      await cofre.borrar();
    } catch (e) {
      return this.avisos.error(e);
    }
    this.parar();
    this.cuitEscrito = '';
    this.porGuardar = null;
    this.periodos = {};
    this.perfil.set(null);
    this.metricas.set(null);
    this.lectura.set(null);
    this.guardado.set(false);
    this.pideClave.set(true);
    if (guardado) this.avisos.mostrar('ok', 'No queda nada tuyo guardado en este celular.', 'Datos borrados');
    await this.cerrarVisita();
  }

  /** El token vencio: se usa la clave guardada o, si no hay, se pide. */
  private async reingresar() {
    this.api.usarToken('');
    const clave = (await cofre.leer().catch(() => null))?.clave;
    const cuit = this.perfil()?.cuit;
    if (clave && cuit) await this.entrar(cuit, clave, true);
    else this.pideClave.set(true);
  }

  private conocido(): Conocido {
    const { nombre, categoria, actividad } = this.perfil() ?? {};
    return { nombre, categoria, actividad, periodos: this.periodos };
  }

  private empezar(l: EstadoLectura) {
    this.pideClave.set(false);
    this.lectura.set(l);
    this.seguir();
  }

  private parar() {
    clearTimeout(this.reloj);
    this.reloj = undefined;
    this.sinConexion.set(false);
  }

  /** Mientras el servidor lee, se pregunta cómo va. */
  private seguir() {
    clearTimeout(this.reloj);
    const este = (this.reloj = setTimeout(async () => {
      try {
        const r = await firstValueFrom(this.api.lectura());
        // Mientras respondía se canceló o empezó otra.
        if (this.reloj !== este) return;
        this.sinConexion.set(false);
        this.lectura.set(r.lectura);
        if (r.lectura.estado !== 'leyendo') return void (await this.terminar(r.lectura, r.resultado));
      } catch (e) {
        if (this.reloj !== este) return;
        if (vencio(e)) return void (await this.terminar({ estado: 'error', pasos: [], error: 'Se cortó la lectura: volvé a intentar.' }, null));
        this.sinConexion.set(true);
      }
      this.seguir();
    }, CADA));
  }

  private async terminar(l: EstadoLectura, r: Resultado | null) {
    this.parar();
    this.lectura.set(l);
    const clave = this.porGuardar;
    this.porGuardar = null;
    if (r) {
      const g = { ...r, metricas: fusionar(this.metricas(), r.metricas) };
      this.mostrar(g);
      if (this.guardado()) await this.guardar({ ...g, clave: clave ?? (await this.claveGuardada()) });
    }
    if (l.estado === 'lista') this.avisos.mostrar('ok', 'Tus métricas están al día.');
    // ARCA cerró su sesión antes que venciera el token.
    else if (l.motivo === 'sesion') await this.reingresar();
    else if (!r) {
      if (l.motivo === 'clave') await this.descartarClave();
      if (l.motivo === 'clave' || !this.perfil()) this.pideClave.set(true);
      else this.avisos.mostrar('error', l.error ?? 'No se pudo leer ARCA.');
    }
  }

  private claveGuardada = async () => (await cofre.leer().catch(() => null))?.clave ?? null;

  /** ARCA la rechazó: no se insiste con ella, para no bloquear la cuenta. */
  private async descartarClave() {
    const g = await cofre.leer().catch(() => null);
    if (g?.clave) await this.guardar({ ...g, clave: null });
  }

  private async guardar(g: Guardado) {
    try {
      await cofre.guardar(g);
    } catch (e) {
      this.avisos.error(e);
    }
  }

  private mostrar(r: Resultado) {
    const vieja = Date.now() - Date.parse(r.metricas.ultima_actualizacion ?? '') > DIAS_LECTURA_RECIENTE * 86_400_000;
    this.perfil.set(r.perfil);
    this.metricas.set(vieja ? { ...r.metricas, nivel_riesgo: 'sin_datos' as const } : r.metricas);
    this.ipc.set(r.ipc);
    if (r.tabla.length) this.tabla.set(r.tabla);
    this.periodos = r.periodos;
  }

  /** Que el servidor borre ya lo que tenga en la memoria; si no se llega, se borra solo al vencer el token. */
  private async cerrarVisita() {
    if (!this.api.conToken) return;
    await firstValueFrom(this.api.salir()).catch(() => undefined);
    this.api.usarToken('');
  }
}
