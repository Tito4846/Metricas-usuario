import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { fusionar, type Conocido, type EstadoLectura, type Perfil, type PeriodosLeidos, type Resultado } from '@shared/gestor';
import type { AjusteIpc, CategoriaArca, MetricasCliente } from '@shared/models';
import { ApiService, SIN_SERVIDOR } from './api.service';
import { AvisosService } from './avisos.service';
import { cofre, type Guardado } from './cofre';

const CADA = 1500;
const SIN_GUARDAR = 'No guardaste estos datos: para volver a ver las métricas vas a tener que ingresar de nuevo.';
/** Una lectura más vieja que esto ya no alcanza para decir el riesgo. */
const DIAS_LECTURA_RECIENTE = 30;

/** Una cuenta guardada, sin la clave: esa se lee del cofre recién cuando hace falta. */
export type Cuenta = Omit<Guardado, 'clave'>;
const sinClave = ({ clave: _, ...c }: Guardado): Cuenta => c;

const vencio = (e: unknown) => e instanceof HttpErrorResponse && e.status === 401;

/**
 * Las cuentas guardadas, la que se está mirando, sus métricas y cómo va la lectura. Al abrir se muestra lo guardado en el celular;
 * para actualizar se usa el token y, si vencio, la clave guardada o la que se vuelva a ingresar.
 */
@Injectable({ providedIn: 'root' })
export class SesionStore {
  private readonly api = inject(ApiService);
  private readonly avisos = inject(AvisosService);

  readonly listo = signal(false);
  readonly puedeGuardar = cofre.disponible;
  readonly perfil = signal<Perfil | null>(null);
  /** Las guardadas en este celular, la última que se usó primero. */
  readonly cuentas = signal<Cuenta[]>([]);
  /** Dio permiso: sus datos están en el celular. Si no, solo en la memoria hasta cerrar la app. */
  readonly guardado = signal(false);
  readonly metricas = signal<MetricasCliente | null>(null);
  readonly ipc = signal<AjusteIpc | null>(null);
  /** Montos vigentes de ARCA; vacía si no se pudieron leer: esos cuadros no salen. */
  readonly tabla = signal<CategoriaArca[]>([]);
  private periodos: PeriodosLeidos = {};

  readonly lectura = signal<EstadoLectura | null>(null);
  readonly leyendo = computed(() => this.lectura()?.estado === 'leyendo');
  /** Se mandó la clave y el servidor todavía no contestó. */
  private readonly entrando = signal(false);
  /** Mientras tanto no se cambia de cuenta. */
  readonly ocupado = computed(() => this.leyendo() || this.entrando());
  readonly pideClave = signal(false);
  /** Se cortó internet mientras se leía: se sigue intentando. */
  readonly sinConexion = signal(false);
  /** El último que se escribió: si ARCA rechaza la clave, no hay que volver a ponerlo. */
  cuitEscrito = '';

  /** La clave de esta lectura, a la espera de que ARCA la acepte. Solo si hay permiso para guardarla. */
  private porGuardar: string | null = null;
  private cola: Promise<unknown> = Promise.resolve();
  private reloj?: ReturnType<typeof setTimeout>;

  async iniciar() {
    const l = await this.leerCofre();
    // Con una sola se abre directo; con varias, primero se elige.
    if (l.length === 1) this.abrir(l[0]);
    else this.pideClave.set(!l.length);
    this.listo.set(true);
  }

  yaGuardada = (cuit: string) => this.cuentas().some((c) => c.perfil.cuit === cuit);

  /** Pasa a otra de las guardadas. */
  async elegir(cuit: string) {
    if (this.ocupado() || cuit === this.perfil()?.cuit || !(await this.dejar())) return;
    const g = await this.guardada(cuit);
    if (!g) return;
    this.abrir(g);
    await this.enElCofre((l) => [g, ...l.filter((x) => x.perfil.cuit !== cuit)]);
  }

  /** Vuelve a la lista de cuentas o, si no hay ninguna, al ingreso. */
  async verCuentas() {
    if (!this.ocupado() && (await this.dejar())) this.pideClave.set(!this.cuentas().length);
  }

  /** Entrar con un CUIT que no está en la lista. */
  async agregar() {
    if (!this.ocupado() && (await this.dejar())) this.pideClave.set(true);
  }

  async entrar(cuit: string, clave: string, guardar: boolean) {
    if (this.ocupado()) return;
    this.cuitEscrito = cuit;
    // Si ya estaba en la lista, se sigue desde lo último que se leyó.
    const previa = !this.perfil() && guardar ? this.cuentas().find((c) => c.perfil.cuit === cuit) : undefined;
    if (previa) this.mostrar(previa);
    this.guardado.set(guardar);
    this.porGuardar = guardar ? clave : null;
    if (SIN_SERVIDOR) return this.avisos.mostrar('error', 'Esta versión de la app no tiene configurado el servidor que lee ARCA.', 'Falta el servidor');
    this.entrando.set(true);
    try {
      const r = await firstValueFrom(this.api.entrar({ cuit, clave, ...this.conocido() }));
      this.api.usarToken(r.token);
      this.empezar(r.lectura);
    } catch (e) {
      this.porGuardar = null;
      this.avisos.error(e);
    } finally {
      this.entrando.set(false);
    }
  }

  async actualizar() {
    if (this.ocupado()) return;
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

  /** Borra del celular la cuenta que se está mirando; las demás quedan. */
  async olvidar() {
    const guardado = this.guardado();
    const { cuit, nombre } = this.perfil()!;
    const si = await this.avisos.confirmar(guardado
      ? { titulo: '¿Borrar esta cuenta?', detalle: `Se borran de este celular el CUIT, la clave fiscal y las métricas de ${nombre}. En ARCA no cambia nada.`, boton: 'Borrar', peligro: true }
      : { titulo: '¿Salir?', detalle: SIN_GUARDAR, boton: 'Salir' });
    if (!si) return;
    try {
      if (guardado) await this.cambiarCofre((l) => l.filter((x) => x.perfil.cuit !== cuit));
    } catch (e) {
      return this.avisos.error(e);
    }
    this.limpiar();
    this.pideClave.set(!this.cuentas().length);
    if (guardado) this.avisos.mostrar('ok', 'No queda nada de esa cuenta en este celular.', 'Cuenta borrada');
  }

  /** Antes de pasar a otra: si esta no se guardó, avisa que se pierde. */
  private async dejar(): Promise<boolean> {
    if (this.perfil() && !this.guardado() && !(await this.avisos.confirmar({ titulo: '¿Salir de esta cuenta?', detalle: SIN_GUARDAR, boton: 'Salir' }))) return false;
    this.limpiar();
    return true;
  }

  private limpiar() {
    this.parar();
    this.cuitEscrito = '';
    this.porGuardar = null;
    this.periodos = {};
    this.perfil.set(null);
    this.metricas.set(null);
    this.lectura.set(null);
    this.guardado.set(false);
    this.pideClave.set(false);
    void this.cerrarVisita();
  }

  private abrir(g: Guardado) {
    this.guardado.set(true);
    this.mostrar(g);
    this.pideClave.set(!g.clave);
  }

  /** El token vencio: se usa la clave guardada o, si no hay, se pide. */
  private async reingresar() {
    this.api.usarToken('');
    const cuit = this.perfil()?.cuit;
    const clave = cuit && (await this.guardada(cuit))?.clave;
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
      if (this.guardado()) await this.guardar({ ...g, clave: clave ?? (await this.guardada(g.perfil.cuit))?.clave ?? null });
    }
    if (l.estado === 'lista') this.avisos.mostrar('ok', 'Tus métricas están al día.');
    // ARCA cerró su sesión antes que venciera el token.
    else if (l.motivo === 'sesion') await this.reingresar();
    else if (!r) {
      if (l.motivo === 'clave') await this.descartarClave(clave);
      if (l.motivo === 'clave' || !this.perfil()) this.pideClave.set(true);
      else this.avisos.mostrar('error', l.error ?? 'No se pudo leer ARCA.');
    }
  }

  /** ARCA la rechazó: no se insiste con ella, para no bloquear la cuenta. */
  private async descartarClave(rechazada: string | null) {
    const g = await this.guardada(this.perfil()?.cuit ?? this.cuitEscrito);
    // Si se escribió mal una nueva, la guardada puede seguir sirviendo.
    if (g?.clave && (!rechazada || g.clave === rechazada)) await this.guardar({ ...g, clave: null });
  }

  /** Queda primera en la lista. */
  private guardar = (g: Guardado) => this.enElCofre((l) => [g, ...l.filter((x) => x.perfil.cuit !== g.perfil.cuit)]);

  private guardada = async (cuit: string) => (await this.leerCofre()).find((x) => x.perfil.cuit === cuit) ?? null;

  private async leerCofre(): Promise<Guardado[]> {
    const l = await cofre.leer().catch(() => []);
    this.cuentas.set(l.map(sinClave));
    return l;
  }

  private enElCofre = (cambio: (l: Guardado[]) => Guardado[]) => this.cambiarCofre(cambio).catch((e) => this.avisos.error(e));

  /** De a un cambio por vez: cada uno parte de lo que dejó el anterior. Si no se puede leer, no se pisa nada. */
  private cambiarCofre(cambio: (l: Guardado[]) => Guardado[]): Promise<void> {
    const este = this.cola.then(async () => {
      const l = cambio(await cofre.leer());
      await (l.length ? cofre.guardar(l) : cofre.borrar());
      this.cuentas.set(l.map(sinClave));
    });
    this.cola = este.catch(() => undefined);
    return este;
  }

  private mostrar(r: Resultado | Cuenta) {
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
    const chau = firstValueFrom(this.api.salir());
    // Ya mismo: mientras el servidor contesta se puede haber entrado con otra.
    this.api.usarToken('');
    await chau.catch(() => undefined);
  }
}
