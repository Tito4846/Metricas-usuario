import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright-core';
import { leerComprobantes } from './comprobantes';
import { nombreTipo, type Comprobante } from './fiscal';
import { periodosDescarga } from './motor';
import { claveDe, periodoDelTexto, ponerPeriodos, textoPdf, type Periodos } from './periodos';
import { categoriasArca } from '../datos/categorias-arca';
import { actividadDe, categoriaDeJson, categoriaPorCuota, leerCcma, leerMonotributo, pagosVacios, type DatosMonotributo, type Tabla } from './pagos';
import type { DatosPagosArca, Representado } from '@shared/models';

/**
 * Bot de ARCA: Mis Comprobantes › Emitidos y Recibidos, CCMA, Portal Monotributo y
 * Comprobantes en línea › Consultas.
 * Solo lee: no emite, no presenta, no genera pagos ni adhiere servicios.
 *
 * Las direcciones se pueden cambiar con ARCA_LOGIN y ARCA_PORTAL (lo usan las pruebas).
 */
const LOGIN = process.env['ARCA_LOGIN'] || 'https://auth.afip.gob.ar/contribuyente_/login.xhtml';
const PORTAL = process.env['ARCA_PORTAL'] || 'https://portalcf.cloud.afip.gob.ar/portal/app/';

const USUARIO = '[id="F1:username"]';
const SIGUIENTE = '[id="F1:btnSiguiente"]';
const CLAVE = '[id="F1:password"]';
const INGRESAR = '[id="F1:btnIngresar"]';
const MENSAJE = '[id="F1:msg"]';
const BUSCADOR = '#buscadorInput';
const CAPTCHA = '[id="F1:captcha"], [id*="captcha" i], iframe[src*="captcha" i]';

export type Registrar = (m: string) => void;

const formatear = (c: string) => `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}`;
const ddmmaaaa = (d: Date) => d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const visible = (page: Page, s: string) => page.locator(s).first().isVisible().catch(() => false);

/** El Chrome del bot trabaja sin ventana (headless), salvo con BOT_VISIBLE=1. */
const A_LA_VISTA = process.env['BOT_VISIBLE'] === '1';

/** La sesión de ARCA que había quedado abierta ya no sirve, y no hay clave para abrir otra. */
export class SesionVencida extends Error {}

/** ARCA no aceptó la clave de un cliente: es de ese cliente, no un problema de ARCA. */
export class ClaveRechazada extends Error {}

/** El servicio no está en el portal del cliente: hay que habilitarlo. */
export class ServicioAusente extends Error {}

/** Los CUIT (11 dígitos) que aparecen en un texto, con o sin guiones. */
export function cuitsDe(texto: string): string[] {
  return [...texto.matchAll(/(?<!\d)(\d{2})-?(\d{8})-?(\d)(?!\d)/g)].map((m) => m[1] + m[2] + m[3]);
}

/** El texto y las tablas de la página, marcos incluidos. Falla si es de otro contribuyente. */
async function leerPantalla(p: Page, cuit: string): Promise<{ tablas: Tabla[]; texto: string }> {
  const marcos = await Promise.all(
    p.frames().map((f) =>
      f.evaluate(() => {
        const tablas = [...document.querySelectorAll('table')]
          // Las tablas que solo acomodan la página tienen otras adentro.
          .filter((t) => !t.querySelector('table') && t.getClientRects().length > 0)
          .map((t) => [...t.rows].map((r) => [...r.cells].flatMap((c) => {
            return [c.innerText, ...Array.from({ length: Math.min(c.colSpan, 20) - 1 }, () => '')];
          })));
        return { tablas, texto: document.body?.innerText ?? '' };
      }).catch(() => ({ tablas: [] as Tabla[], texto: '' })),
    ),
  );
  const texto = marcos.map((m) => m.texto).join('\n');
  const cuits = cuitsDe(texto);
  if (cuits.length && !cuits.includes(cuit)) throw new Error('La pantalla de ARCA es de otro CUIT: no se usa.');
  return { tablas: marcos.flatMap((m) => m.tablas), texto };
}

/** El primer botón o enlace a la vista con ese texto, en cualquier marco. */
async function botonDe(p: Page, patron: RegExp): Promise<Locator | null> {
  for (const f of p.frames()) {
    const l = f.locator('button:visible, a:visible, input[type=submit]:visible, input[type=button]:visible, [role=tab]:visible');
    const textos = await l.evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value || (e as HTMLElement).innerText || e.getAttribute('title') || '')).catch(() => [] as string[]);
    const i = textos.findIndex((t) => patron.test(t.trim()));
    if (i >= 0) return l.nth(i);
  }
  return null;
}

/**
 * Si la clave representa a varios, CCMA pide antes «Selecciona la CUIT a representar»: elige la
 * del cliente, nunca otra. Devuelve si hizo falta elegir.
 */
export async function elegirCuitCcma(p: Page, cuit: string): Promise<boolean> {
  for (const f of p.frames()) {
    const lista = f.locator('select[name="selectCuit"]:visible').first();
    if (!(await lista.count().catch(() => 0))) continue;
    const opciones = await lista.locator('option').evaluateAll((es) => es.map((e) => `${(e as HTMLOptionElement).value} ${(e as HTMLOptionElement).text}`));
    const i = opciones.findIndex((t) => {
      const c = new Set(cuitsDe(t));
      return c.size === 1 && c.has(cuit);
    });
    if (i < 0) throw new Error('CCMA pidió elegir a quién representar y tu CUIT no está en la lista.');
    await lista.selectOption({ index: i });
    await f.locator('input[name="btnEnvia"]').click();
    await lista.waitFor({ state: 'hidden' }).catch(() => {
      throw new Error('CCMA no avanzó después de elegir tu CUIT.');
    });
    await p.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    return true;
  }
  return false;
}

/** Las palabras de un nombre, sin importar orden, comas ni tildes. */
const palabras = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().match(/[A-Z0-9]+/g)?.sort().join(' ') ?? '';

/** Los que puede emitir un monotributista. */
const TIPOS = [11, 12, 13, 15, 19, 20, 21, 211, 212, 213];

/** Lo más que se espera por cliente bajando PDF; lo que falte se lee la próxima vez. */
const TOPE_PERIODOS = 4 * 60_000;

export type SesionArca = Awaited<ReturnType<BrowserContext['storageState']>>;

export class Arca {
  private constructor(
    private readonly navegador: Browser,
    private readonly contexto: BrowserContext,
    private readonly page: Page,
    private readonly registrar: Registrar,
    /** El cliente con cuya clave se entra; null: solo el Chrome, sin sesión. */
    private readonly como: { cuit: string; clave: string | null } | null = null,
  ) {}

  /** El contribuyente, si Mis Comprobantes no pide elegir a quién representar. */
  private directo: string | null = null;

  private mc: Page | null = null;
  private urlLista = '';

  /** Abre Chrome sin ventana (BOT_VISIBLE=1 la muestra). Para leer hay que `entrarComo` un cliente. */
  static async abrir(registrar: Registrar): Promise<Arca> {
    const navegador = await chromium.launch({
      channel: 'chrome',
      headless: !A_LA_VISTA,
      args: A_LA_VISTA ? ['--start-maximized'] : ['--window-size=1920,1080'],
    });
    try {
      const contexto = await Arca.nuevoContexto(navegador);
      return new Arca(navegador, contexto, await contexto.newPage(), registrar);
    } catch (e) {
      await navegador.close().catch(() => undefined);
      throw e;
    }
  }

  /** Otra sesión en el mismo Chrome, aislada de las demás: con la clave, o con una sesión de ARCA que siga abierta. */
  async entrarComo(cuit: string, clave: string | null, abierta?: SesionArca): Promise<Arca> {
    const contexto = await Arca.nuevoContexto(this.navegador, abierta);
    return new Arca(this.navegador, contexto, await contexto.newPage(), this.registrar, { cuit, clave });
  }

  private static async nuevoContexto(navegador: Browser, storageState?: SesionArca): Promise<BrowserContext> {
    const contexto = await navegador.newContext({
      storageState,
      viewport: A_LA_VISTA ? null : { width: 1600, height: 900 },
      locale: 'es-AR',
      timezoneId: 'America/Argentina/Buenos_Aires',
      acceptDownloads: true,
    });
    // tsx envuelve las funciones con «__name», que no existe dentro de la página.
    await contexto.addInitScript('globalThis.__name = globalThis.__name || ((fn) => fn);');
    contexto.setDefaultTimeout(30_000);
    return contexto;
  }

  get contextoChrome(): BrowserContext {
    return this.contexto;
  }

  /** Las cookies de ARCA, para actualizar un rato después sin pedir la clave de nuevo. */
  sesionAbierta(): Promise<SesionArca> {
    return this.contexto.storageState();
  }

  async cerrar(): Promise<void> {
    await (this.como ? this.contexto : this.navegador).close().catch(() => undefined);
  }

  // ---------- Sesión ----------

  /** Va directo a la pantalla de ingreso; si ya había entrado, prueba antes el portal. */
  async iniciarSesion(): Promise<void> {
    const c = this.como;
    if (!c) throw new Error('Falta la clave fiscal.');
    const conSesion = (await this.contexto.cookies()).length > 0;
    await this.page.goto(conSesion ? PORTAL : LOGIN, { waitUntil: 'domcontentloaded' });
    await this.page.locator(`${BUSCADOR}, ${USUARIO}`).first().waitFor({ state: 'visible' }).catch(() => {
      throw new Error('ARCA no mostró el portal ni la pantalla de ingreso. Puede estar caída: probá en unos minutos.');
    });
    if (await visible(this.page, BUSCADOR)) {
      this.registrar('Sesión de ARCA vigente: no hace falta volver a entrar.');
      return;
    }
    if (!c.clave) throw new SesionVencida('Se cerró la sesión de ARCA: ingresá tu clave para actualizar.');
    if (conSesion) {
      await this.page.goto(LOGIN, { waitUntil: 'domcontentloaded' });
      await this.page.locator(USUARIO).waitFor({ state: 'visible' });
    }
    this.registrar('Entrando a ARCA con tu clave...');
    await this.page.locator(USUARIO).fill(c.cuit);
    await this.page.locator(SIGUIENTE).click();
    await this.esperarCualquiera([CLAVE, MENSAJE, CAPTCHA]);
    await this.avisarCaptcha(CLAVE);
    if (!(await visible(this.page, CLAVE))) throw await this.rechazo();
    await this.page.locator(CLAVE).fill(c.clave);
    // Ya no hace falta: no queda ni en la memoria.
    c.clave = null;
    if (await visible(this.page, CAPTCHA)) await this.avisarCaptcha(BUSCADOR);
    else {
      await this.page.locator(INGRESAR).click();
      await Promise.race([this.esperarCualquiera([BUSCADOR, MENSAJE, CAPTCHA]), this.salirDelLogin(30_000)]);
      await this.irAlPortal();
    }
    if (!(await visible(this.page, BUSCADOR))) {
      await this.avisarCaptcha(BUSCADOR);
    }
    if (!(await visible(this.page, BUSCADOR))) {
      const t = (await this.page.locator(MENSAJE).first().innerText().catch(() => '')).trim();
      if (t) throw await this.rechazo();
      throw new Error('ARCA pidió un paso más para entrar con tu clave (por ejemplo, cambiarla): entrá vos a ARCA y completalo.');
    }
  }

  /** Espera a que ARCA deje la pantalla de ingreso (otra dirección, sin contar los pasos del mismo sitio). */
  private async salirDelLogin(timeout: number): Promise<void> {
    await this.page.waitForURL((u) => !this.enLogin(u.href), { timeout, waitUntil: 'commit' }).catch(() => undefined);
  }

  private enLogin(url: string): boolean {
    return new URL(url).origin === new URL(LOGIN).origin;
  }

  /** Entrando directo al login, ARCA puede no terminar en el portal: si ya salió de ahí, se lo abre. */
  private async irAlPortal(): Promise<void> {
    if (this.page.isClosed() || this.enLogin(this.page.url())) return;
    if (!this.page.url().startsWith(new URL(PORTAL).origin)) await this.page.goto(PORTAL, { waitUntil: 'domcontentloaded' });
    await this.esperarCualquiera([BUSCADOR, USUARIO]);
  }

  private async esperarCualquiera(selectores: string[]): Promise<void> {
    await this.page.locator(selectores.map((s) => s.split(',').map((x) => `${x.trim()}:visible`).join(', ')).join(', ')).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  }

  /** No se resuelven captchas: los tiene que completar una persona. */
  private async avisarCaptcha(sigue: string): Promise<void> {
    if (!(await visible(this.page, CAPTCHA)) || (sigue === CLAVE && (await visible(this.page, CLAVE)))) return;
    // La sesión no se guarda: se completa en el momento, en la ventana del bot.
    if (A_LA_VISTA) {
      this.registrar('⚠ ARCA pidió un captcha: completalo en la ventana de Chrome y tocá «Ingresar». Espero 2 minutos.');
      await this.page.locator(`${sigue}, ${MENSAJE}`).filter({ visible: true }).first().waitFor({ timeout: 120_000 }).catch(() => {
        throw new Error('ARCA pidió un captcha y no se completó a tiempo.');
      });
      return;
    }
    throw new Error('ARCA pidió un captcha y el bot trabaja sin ventana: no se puede completar. Probá más tarde.');
  }

  private async rechazo(): Promise<Error> {
    const t = (await this.page.locator(MENSAJE).first().innerText().catch(() => '')).trim();
    if (!/clave|usuario|incorrect|n[uú]mero/i.test(t)) return new Error(`ARCA no dejó entrar con tu clave${t ? ` («${t}»)` : ''}.`);
    return new ClaveRechazada(`ARCA rechazó la clave fiscal («${t}»). Revisala y volvé a ingresarla.`);
  }

  // ---------- Mis Comprobantes ----------

  /** Abre el servicio y lee a quiénes representa la cuenta. */
  async abrirMisComprobantes(): Promise<Representado[]> {
    if (this.mc) await this.mc.close().catch(() => undefined);
    this.mc = null;
    this.directo = null;
    this.mc = await this.abrirServicio('Mis Comprobantes', /^\s*Mis Comprobantes/i);
    const mc = this.mc;
    const lista = await this.leerRepresentados();
    // Quien no representa a nadie entra derecho a sus comprobantes.
    if (this.como && (await visible(mc, '#btnEmitidos')) && cuitsDe(await mc.locator('body').innerText()).includes(this.como.cuit)) {
      this.directo = this.como.cuit;
      this.urlLista = mc.url();
      return [{ cuit: this.como.cuit, nombre: '' }];
    }
    if (!lista.length) throw new Error('No pude leer la lista de representados de Mis Comprobantes: puede haber cambiado la página de ARCA.');
    this.urlLista = mc.url();
    return lista;
  }

  /** Busca un servicio en el portal y lo abre en su pestaña. Nunca agrega ni adhiere uno que falte. */
  private async abrirServicio(nombre: string, patron: RegExp): Promise<Page> {
    await this.page.goto(PORTAL, { waitUntil: 'domcontentloaded' });
    await this.page.locator(BUSCADOR).fill(nombre);
    // El enlace antes que el renglón que lo contiene: tocar el renglón puede no abrir nada.
    const conNombre = (s: string) => this.page.locator(s).filter({ hasText: patron }).filter({ hasNotText: /agregar|adherir|habilitar/i });
    const opcion = conNombre('a:visible, button:visible').or(conNombre('li:visible, [role="option"]:visible').filter({ hasNot: this.page.locator('a, button') })).first();
    await opcion.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {
      throw new ServicioAusente(`El servicio «${nombre}» no aparece en el portal de ARCA para esta cuenta: hay que habilitarlo en el Administrador de Relaciones.`);
    });
    const lenta = () => new Error(`ARCA no abrió «${nombre}». Puede estar lenta: probá en unos minutos.`);
    // Si el cliente no lo tiene, en vez de abrirlo ARCA pregunta «Estás por agregar el servicio…».
    const ofrece = this.page.getByText(/est[áa]s por agregar el servicio/i).first();
    const pestana = this.contexto.waitForEvent('page', { timeout: 30_000 }).catch(() => null);
    const falta = ofrece.waitFor({ state: 'visible', timeout: 30_000 }).then(() => 'falta' as const, () => pestana);
    await opcion.click().catch(() => {
      throw lenta();
    });
    const p = await Promise.race([pestana, falta]);
    if (p === 'falta') {
      await this.page.getByRole('button', { name: /^\s*cancelar\s*$/i }).first().click({ timeout: 5000 }).catch(() => undefined);
      throw new ServicioAusente(`No tenés «${nombre}» habilitado en ARCA. Entrá con tu clave, buscá «${nombre}», tocá «Continuar» para agregarlo y volvé a actualizar.`);
    }
    if (!p) throw lenta();
    await p.waitForLoadState('domcontentloaded');
    return p;
  }

  // ---------- Pagos: CCMA y Portal Monotributo ----------

  /**
   * La deuda de CCMA y la categoría, la cuota y el débito del Portal Monotributo.
   * No falla: si algo no se pudo leer, lo dice en `estado`. En CCMA solo se toca
   * «Cálculo de deuda»; nunca se genera un VEP ni se reimputa un pago.
   */
  async pagos(carpeta: string, conCategoria = false): Promise<{ datos: DatosPagosArca; avisos: string[]; actividad: string | null }> {
    const r = await this.leerPagos(carpeta);
    const { datos, avisos } = r;
    const escalas = await categoriasArca().catch(() => null);
    if (!datos.categoria_vigente) {
      datos.categoria_vigente = categoriaPorCuota(r.integrado, datos.cuota_mensual || null, escalas?.categorias ?? []);
      if (datos.categoria_vigente) this.registrar(`El portal no mostró la categoría: por lo que paga, es la ${datos.categoria_vigente}.`);
      else {
        avisos.push(conCategoria ? 'El Portal Monotributo no mostró la categoría: sigue la que estaba cargada.' : 'No se pudo averiguar la categoría: ni el Portal Monotributo ni lo que paga la muestran.');
      }
    }
    return { datos, avisos, actividad: actividadDe(r.pantalla, datos.categoria_vigente, r.integrado, escalas?.categorias ?? []) };
  }

  private async leerPagos(carpeta: string): Promise<{ datos: DatosPagosArca; avisos: string[]; integrado: number | null; pantalla: string }> {
    const cuit = this.como!.cuit;
    const avisos: string[] = [];
    let pantalla = '';
    let deJson: string | null = null;
    // Si la página pide los datos aparte, la categoría puede venir ahí antes que en la pantalla.
    const escuchar = async (r: import('playwright-core').Response) => {
      if (!/json/i.test(r.headers()['content-type'] ?? '') || !/monotributo/i.test(r.url())) return;
      deJson = categoriaDeJson(await r.json().catch(() => null)) ?? deJson;
    };
    let mono: DatosMonotributo = { categoria_vigente: null, cuota_mensual: null, debito_automatico: null };
    this.contexto.on('response', escuchar);
    try {
      mono = await this.enServicio('Monotributo', /^\s*(portal )?monotributo/i, carpeta, 'monotributo', async (p) => {
        // Los datos pueden tardar un poco más que la página.
        for (let i = 0; ; i++) {
          pantalla = (await leerPantalla(p, cuit)).texto;
          const r = leerMonotributo(pantalla);
          if (r.categoria_vigente) return r;
          if (i === 8) {
            r.categoria_vigente = deJson;
            if (deJson) return r;
            if (r.cuota_mensual == null && !r.debito_automatico) throw new Error('no se reconoció ningún dato');
            return r;
          }
          await p.waitForTimeout(1500);
        }
      }, (r) => !!r.categoria_vigente && !!r.debito_automatico);
    } catch (e) {
      avisos.push(`Portal Monotributo: ${(e as Error).message.split('\n')[0]}`);
    } finally {
      this.contexto.off('response', escuchar);
    }
    let integrado: number | null = null;
    const delPortal = { ...mono, cuota_mensual: mono.cuota_mensual ?? 0 };
    try {
      const deuda = await this.enServicio('CCMA', /^\s*CCMA|cuenta corriente de (contribuyentes )?monotributistas/i, carpeta, 'ccma', async (p) => {
        const eligio = await elegirCuitCcma(p, cuit);
        await this.calcularDeuda(p);
        const { tablas, texto } = await this.todosLosPeriodos(p, cuit);
        // Habiendo varios para elegir, la deuda tiene que decir que es de este cliente.
        if (eligio && !cuitsDe(texto).includes(cuit)) throw new Error('No se pudo confirmar que la deuda de CCMA sea tuya: no se usa.');
        return leerCcma(tablas, texto);
      });
      if (deuda) {
        const { cuota, integrado: i, ...d } = deuda;
        integrado = i;
        // Si el portal no muestra la cuota, es lo que se liquidó en el último mes.
        const cuota_mensual = delPortal.cuota_mensual || (cuota ?? 0);
        if (!cuota_mensual) avisos.push('ARCA no mostró la cuota mensual.');
        return { datos: { ...pagosVacios('ok'), ...delPortal, ...d, cuota_mensual, actualizada_en: new Date().toISOString() }, avisos, integrado, pantalla };
      }
      const mensaje = 'CCMA no mostró si hay deuda o no: revisalo a mano.';
      return { datos: { ...pagosVacios('sin_datos', mensaje), ...delPortal }, avisos: [...avisos, `Pagos ARCA: ${mensaje}`], integrado, pantalla };
    } catch (e) {
      const mensaje = (e as Error).message.split('\n')[0];
      return { datos: { ...pagosVacios(e instanceof ServicioAusente ? 'sin_delegacion' : 'error', mensaje), ...delPortal }, avisos: [...avisos, `Pagos ARCA: ${mensaje}`], integrado, pantalla };
    }
  }

  /** Abre un servicio, lo lee y cierra su pestaña. Si faltó algo, guarda la pantalla para corregir el bot. */
  private async enServicio<T>(nombre: string, patron: RegExp, carpeta: string, archivo: string, leer: (p: Page) => Promise<T>, completo: (r: T) => boolean = (r) => r != null): Promise<T> {
    const p = await this.abrirServicio(nombre, patron);
    const guardar = async () => {
      const ruta = join(carpeta, `diagnostico_${this.como!.cuit}_${archivo}`);
      await p.screenshot({ path: `${ruta}.png`, fullPage: true, timeout: 8000 }).catch(() => undefined);
      const html = await Promise.all(p.frames().map((f) => f.content().catch(() => '')));
      await writeFile(`${ruta}.html`, html.join('\n<!-- otro marco -->\n'), 'utf-8').catch(() => undefined);
    };
    try {
      await p.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      const r = await leer(p);
      if (!completo(r)) await guardar();
      return r;
    } catch (e) {
      await guardar();
      throw e;
    } finally {
      await p.close().catch(() => undefined);
    }
  }

  /** CCMA › Cuenta corriente › «Cálculo de deuda», con el período y la fecha que propone ARCA. */
  private async calcularDeuda(p: Page): Promise<void> {
    const boton = (patron: RegExp) => botonDe(p, patron);
    const CALCULO = /^c[áa]lculo de (la )?deuda/i;
    let calcular = await boton(CALCULO);
    if (!calcular) {
      await (await boton(/^cuenta corriente$/i))?.click();
      await p.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      calcular = await boton(CALCULO);
    }
    if (!calcular) throw new Error('CCMA no mostró el botón «Cálculo de deuda».');
    await calcular.click();
    await p.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
  }

  /** CCMA muestra de a 12 meses: se pide el máximo por página (48) y se pasa a las siguientes. */
  private async todosLosPeriodos(p: Page, cuit: string): Promise<{ tablas: Tabla[]; texto: string }> {
    const meses = (x: { tablas: Tabla[] }) => JSON.stringify(x.tablas.flat(2).filter((t) => /^\s*\d{2}\/\d{4}\s*$/.test(t)));
    let actual = await leerPantalla(p, cuit);
    for (let i = 0; i < 6 && !/total saldo deudor/i.test(actual.texto); i++) {
      await p.waitForTimeout(1500);
      actual = await leerPantalla(p, cuit);
    }
    /** Espera a que cambien los meses; si no cambian, queda lo que había. */
    const cambiar = async (accion: () => Promise<unknown>): Promise<boolean> => {
      const antes = meses(actual);
      await accion();
      for (let i = 0; i < 20; i++) {
        await p.waitForTimeout(1000);
        const nuevo = await leerPantalla(p, cuit);
        // Mientras carga, la lista queda vacía.
        if (meses(nuevo) === antes || meses(nuevo) === '[]') continue;
        actual = nuevo;
        return true;
      }
      return false;
    };
    const marco = async () => {
      for (const f of p.frames()) if (await f.locator('#rango').count().catch(() => 0)) return f;
      return null;
    };
    const siguiente = async () => (await marco())?.locator('#mas0:visible') ?? null;
    const haySiguiente = async () => ((await (await siguiente())?.count().catch(() => 0)) ?? 0) > 0;
    if (await haySiguiente()) await cambiar(async () => (await marco())!.locator('#rango').selectOption('48'));
    const tablas = [...actual.tablas];
    for (let i = 0; i < 10 && (await haySiguiente()); i++) {
      if (!(await cambiar(async () => (await siguiente())!.click()))) break;
      tablas.push(...actual.tablas);
    }
    return { tablas, texto: actual.texto };
  }

  /** Los elementos que se pueden tocar y tienen un solo CUIT: cada uno es un contribuyente. */
  private async leerRepresentados(): Promise<Representado[]> {
    const mc = this.mc!;
    await mc.waitForFunction(() => /\d{2}-?\d{8}-?\d/.test(document.body?.innerText ?? ''), undefined, { timeout: 30_000 }).catch(() => undefined);
    const textos = await mc.locator('a, button, [onclick]').evaluateAll((es) => es.map((e) => (e as HTMLElement).innerText ?? ''));
    const r = new Map<string, Representado>();
    for (const t of textos) {
      const cuits = [...new Set(cuitsDe(t))];
      if (cuits.length !== 1 || r.has(cuits[0])) continue;
      const nombre = t.replace(/\[?\(?\d{2}-?\d{8}-?\d\)?\]?/g, ' ').replace(/\bCUIT\b:?/gi, ' ').replace(/\s+/g, ' ').trim();
      r.set(cuits[0], { cuit: cuits[0], nombre });
    }
    return [...r.values()];
  }

  /** Los comprobantes emitidos o recibidos por ese contribuyente en los últimos 14 meses. */
  async comprobantes(cuit: string, cuales: 'Emitidos' | 'Recibidos', hoy = new Date()): Promise<{ lista: Comprobante[]; avisos: string[] }> {
    const [ultimo, anterior] = periodosDescarga(hoy);
    const { lista, avisos } = await this.consultar(cuit, cuales, ultimo);
    try {
      const antes = await this.consultar(cuit, cuales, anterior);
      return { lista: [...antes.lista, ...lista], avisos: [...new Set([...avisos, ...antes.avisos])] };
    } catch (e) {
      // Lo del último año ya está y alcanza para la categoría: no se pierde por esto.
      return { lista, avisos: [...avisos, `No se pudieron leer los ${cuales} de hace más de un año (${(e as Error).message.split('\n')[0]}): la vista «Devengada» puede quedar incompleta.`] };
    }
  }

  /** Una consulta de Mis Comprobantes, de hasta un año. */
  private async consultar(cuit: string, cuales: 'Emitidos' | 'Recibidos', { desde, hasta }: { desde: Date; hasta: Date }): Promise<{ lista: Comprobante[]; avisos: string[] }> {
    const avisos: string[] = [];
    if (!this.mc || this.mc.isClosed()) await this.abrirMisComprobantes();
    let mc = this.mc!;
    await mc.goto(this.urlLista, { waitUntil: 'domcontentloaded' });
    if (this.directo !== cuit && !(await this.leerRepresentados()).some((r) => r.cuit === cuit)) {
      // La sesión del servicio pudo vencer en el medio de la ejecución.
      this.registrar('Reabriendo Mis Comprobantes...');
      await this.iniciarSesion();
      await this.abrirMisComprobantes();
      mc = this.mc!;
    }
    if (this.directo !== cuit) {
      const contribuyentes = mc.locator('a, button, [onclick]');
      const textos = await contribuyentes.evaluateAll((es) => es.map((e) => (e as HTMLElement).innerText ?? ''));
      const i = textos.findIndex((t) => {
        const c = new Set(cuitsDe(t));
        return c.size === 1 && c.has(cuit);
      });
      if (i < 0) throw new Error('Ese CUIT dejó de aparecer en la lista de Mis Comprobantes.');
      await contribuyentes.nth(i).click();
    }

    const nombrado = new RegExp(cuales, 'i');
    await mc.locator(`#btn${cuales}`).or(mc.getByRole('link', { name: nombrado })).or(mc.getByRole('button', { name: nombrado })).first().click();
    await mc.locator('#fechaEmision').waitFor({ state: 'visible' });

    // Que los datos sean del cliente pedido y no de otro es lo más importante.
    const enPantalla = cuitsDe(await mc.locator('body').innerText());
    let confirmado = enPantalla.includes(cuit);

    const rango = `${ddmmaaaa(desde)} - ${ddmmaaaa(hasta)}`;
    await mc.locator('#fechaEmision').fill(rango);
    // El calendario recién toma lo escrito con el «keyup»; sin eso, al salir vuelve a poner su fecha.
    await mc.locator('#fechaEmision').dispatchEvent('keyup');
    await mc.locator('#fechaEmision').press('Tab');
    const puesto = (await mc.locator('#fechaEmision').inputValue()).trim();
    if (puesto !== rango) throw new Error(`Mis Comprobantes no aceptó el período (quedó en «${puesto}»).`);

    // Si la respuesta interna trae la lista, sirve para controlar que el archivo esté completo.
    let esperados: number | null = null;
    const escuchar = async (r: import('playwright-core').Response) => {
      if (!/listaResultados/.test(r.url())) return;
      const j = (await r.json().catch(() => null)) as { datos?: { data?: unknown[] } } | null;
      if (Array.isArray(j?.datos?.data)) esperados = j.datos.data.length;
    };
    mc.on('response', escuchar);
    try {
      await mc.locator('#buscarComprobantes').click();
      const csv = mc.locator('a, button').filter({ hasText: /^\s*CSV\s*$/i }).first();
      const vacio = mc.getByText(/no se encontraron|sin resultados|ning[uú]n (dato|comprobante)|no hay (datos|comprobantes)/i).first();
      await csv.or(vacio).first().waitFor({ state: 'visible', timeout: 90_000 }).catch(() => {
        throw new Error('Mis Comprobantes no terminó la consulta a tiempo.');
      });
      // La tabla puede mostrar «sin datos» un instante antes de cargar.
      await mc.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
      if (await vacio.isVisible()) {
        if (esperados) throw new Error('Mis Comprobantes mostró la tabla vacía, pero informó comprobantes.');
        if (!confirmado) avisos.push('ARCA no mostró el CUIT en pantalla: revisá que la consulta sea la tuya.');
        return { lista: [], avisos };
      }
      const [descarga] = await Promise.all([mc.waitForEvent('download', { timeout: 60_000 }), csv.click()]);
      const nombre = descarga.suggestedFilename();
      const delArchivo = cuitsDe(nombre.replace(/_/g, ' '));
      if (delArchivo.length && !delArchivo.includes(cuit)) throw new Error(`Mis Comprobantes entregó un archivo de otro CUIT (${delArchivo.map(formatear).join(', ')}): no se usa.`);
      confirmado ||= delArchivo.includes(cuit);
      const lista = leerComprobantes(await readFile(await descarga.path()));
      await descarga.delete().catch(() => undefined);
      if (esperados != null && esperados > lista.length) throw new Error(`El archivo trajo ${lista.length} comprobantes de ${esperados}: no se usa.`);
      if (!confirmado) throw new Error('No se pudo confirmar que los comprobantes sean tuyos: no se usan.');
      return { lista, avisos };
    } finally {
      mc.off('response', escuchar);
    }
  }

  // ---------- Comprobantes en línea: el período facturado ----------

  /**
   * Completa el período de los emitidos con el PDF de cada uno. No falla: los que no se
   * pudieron leer quedan sin período. Solo entra a «Consultas»; nunca a «Generar».
   */
  async periodos(cliente: { cuit: string; nombre: string }, lista: Comprobante[], carpeta: string, guardados: Periodos): Promise<Comprobante[]> {
    const { cuit } = cliente;
    const faltan = new Map(lista.filter((c) => c.periodo === undefined && c.numero != null && !(claveDe(c) in guardados)).map((c) => [claveDe(c), c]));
    if (!faltan.size) return ponerPeriodos(lista, guardados);
    this.registrar(`Buscando el período de ${faltan.size} comprobante(s) en Comprobantes en línea...`);
    const total = faltan.size;
    try {
      await this.enServicio('Comprobantes en línea', /^\s*comprobantes en l[ií]nea/i, carpeta, 'periodos', async (p) => {
        await this.elegirEmpresa(p, cliente);
        const inicio = Date.now();
        let error = '';
        for (const rango of periodosDescarga()) {
          const enlaces = (await this.listarEmitidos(p, rango)).filter((e) => faltan.has(e.clave));
          let seguidos = 0;
          // De a tres: son muchos archivos chicos.
          for (let i = 0; i < enlaces.length && seguidos < 3 && Date.now() - inicio < TOPE_PERIODOS; i += 3) {
            const fallas = await Promise.all(enlaces.slice(i, i + 3).map(async (e) => {
              let pdf: Buffer | null = null;
              try {
                const r = await this.contexto.request.get(e.url, { timeout: 30_000 });
                pdf = await r.body();
                if (pdf.subarray(0, 4).toString('latin1') !== '%PDF') throw new Error('ARCA no entregó el PDF');
                guardados[e.clave] = periodoDelTexto(await textoPdf(pdf), cuit, faltan.get(e.clave)!.numero!);
                faltan.delete(e.clave);
                return false;
              } catch (x) {
                // Uno alcanza para corregir el bot.
                if (!error && pdf) await writeFile(join(carpeta, `diagnostico_${cuit}_factura.pdf`), pdf).catch(() => undefined);
                error ||= (x as Error).message.split('\n')[0];
                return true;
              }
            }));
            seguidos = fallas.every(Boolean) ? seguidos + 1 : 0;
          }
        }
        if (error) this.registrar(`⚠ Comprobantes en línea: ${error}.`);
      }, () => faltan.size < total);
    } catch (e) {
      this.registrar(e instanceof ServicioAusente ? '«Comprobantes en línea» no está habilitado.' : `⚠ Comprobantes en línea: ${(e as Error).message.split('\n')[0]}`);
    }
    this.registrar(`Período leído en ${total - faltan.size} de ${total} comprobante(s).${faltan.size ? ` Los demás cuentan en su fecha de emisión (punto de venta ${[...new Set([...faltan.values()].map((c) => c.puntoVenta))].sort((a, b) => a! - b!).join(', ')}).` : ''}`);
    return ponerPeriodos(lista, guardados);
  }

  /** La primera pantalla pide elegir a quién representar. */
  private async elegirEmpresa(p: Page, { cuit, nombre }: { cuit: string; nombre: string }): Promise<void> {
    const empresas = p.locator('input.btn_empresa:visible');
    await empresas.first().waitFor({ timeout: 10_000 }).catch(() => undefined);
    const nombres = await empresas.evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value));
    if (nombres.length) {
      const i = nombres.length === 1 ? 0 : nombres.findIndex((n) => palabras(n) === palabras(nombre));
      if (i < 0) throw new Error('hay varios contribuyentes para elegir y no se pudo saber cuál sos');
      await empresas.nth(i).click();
      await p.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    }
    await leerPantalla(p, cuit);
    const consultas = await botonDe(p, /^consultas?$/i);
    if (!consultas) throw new Error('no se encontró «Consultas»');
    await consultas.click();
    await p.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  }

  /** Busca por fecha de emisión y devuelve la dirección del PDF de cada comprobante. */
  private async listarEmitidos(p: Page, { desde, hasta }: { desde: Date; hasta: Date }): Promise<{ clave: string; url: string }[]> {
    const campo = (id: string, nombre: string) => p.locator(`#${id}, input[name="${nombre}"]`).first();
    if (!(await campo('fed', 'fechaEmisionDesde').isVisible())) {
      await p.goBack({ waitUntil: 'domcontentloaded' });
      await campo('fed', 'fechaEmisionDesde').waitFor({ state: 'visible', timeout: 15_000 });
    }
    for (const [id, nombre, d] of [['fed', 'fechaEmisionDesde', desde], ['feh', 'fechaEmisionHasta', hasta]] as const) {
      await campo(id, nombre).fill(ddmmaaaa(d));
      if ((await campo(id, nombre).inputValue()) !== ddmmaaaa(d)) throw new Error('no aceptó las fechas de la consulta');
    }
    const buscar = await botonDe(p, /^buscar$/i);
    if (!buscar) throw new Error('no se encontró «Buscar»');
    await Promise.all([p.waitForURL(/buscarComprobantesGenerados/i, { timeout: 60_000 }), buscar.click()]);
    await p.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
    const filas = await p.locator('tr').evaluateAll((trs) => trs.flatMap((tr) => {
      const t = tr as HTMLTableRowElement;
      const ver = /imprimirComprobante\.do\?c=\d+/.exec(t.innerHTML);
      return ver && !t.querySelector('table') ? [{ ver: ver[0], celdas: [...t.cells].map((c) => c.innerText.trim()) }] : [];
    }));
    return filas.flatMap(({ ver, celdas }) => {
      const n = celdas.map((c) => /^(\d{4,5})-(\d{8})$/.exec(c)).find(Boolean);
      const tipo = TIPOS.find((t) => celdas.some((c) => palabras(c) === palabras(nombreTipo(t))));
      return n && tipo ? [{ clave: claveDe({ tipo, puntoVenta: +n[1], numero: +n[2] }), url: new URL(ver, p.url()).href }] : [];
    });
  }

  /** Captura y página donde falló, para poder corregir el bot si ARCA cambia. */
  async diagnostico(carpeta: string, nombre: string): Promise<void> {
    const p = this.mc && !this.mc.isClosed() ? this.mc : this.page;
    await p.screenshot({ path: join(carpeta, `${nombre}.png`), timeout: 8000 }).catch(() => undefined);
    // La pantalla de ingreso no se guarda entera.
    if (p === this.mc) await p.content().then((h) => writeFile(join(carpeta, `${nombre}.html`), h, 'utf-8')).catch(() => undefined);
  }
}
