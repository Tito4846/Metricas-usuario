import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Conocido, Perfil } from '@shared/gestor';
import type { MetricasCliente } from '@shared/models';
import { categoriasArca } from '../datos/categorias-arca';
import { ajusteIpc } from '../datos/ipcIndecService';
import { ponerAlDia, sinLectura } from '../datos/metricas';
import type { Sesion } from '../sesiones';
import { Arca, ClaveRechazada, SesionVencida } from './bot';
import { calcularFacturacion, evaluar, isoDia, type Comprobante } from './fiscal';
import { periodo12m } from './motor';

const errorDe = (e: unknown) =>
  /Executable doesn't exist|channel/i.test((e as Error).message) ? 'El servidor no tiene Google Chrome instalado.' : (e as Error).message.split('\n')[0];

/**
 * Una lectura completa: entra a ARCA, baja pagos y comprobantes, y calcula las métricas.
 * Con `clave` null se usa la sesión de ARCA que quedó abierta. La clave no se guarda en ningún lado.
 */
export async function leer(s: Sesion, clave: string | null, conocido: Conocido): Promise<void> {
  const pasos = ['Abriendo Chrome...'];
  s.lectura = { estado: 'leyendo', pasos, error: null };
  s.resultado = null;
  const anotar = (m: string) => void pasos.push(m);
  // Cancelar o salir cambian el estado desde afuera y cierran el Chrome: lo que falle después no es un error.
  const cancelada = () => s.lectura.estado === 'cancelada';

  const intento = new Date().toISOString();
  const perfil: Perfil = { cuit: s.cuit, nombre: conocido.nombre ?? '', categoria: conocido.categoria, actividad: conocido.actividad };
  const periodos = { ...conocido.periodos };
  let base: MetricasCliente | null = null;
  let error: string | null = null;
  let motivo: Sesion['lectura']['motivo'];
  let navegador: Arca | null = null;
  // Las capturas del bot tienen datos personales: van a una carpeta que se borra al terminar.
  const carpeta = await mkdtemp(join(tmpdir(), 'gestor-metricas-'));
  let topes: Record<string, number> = {};
  let tabla: Awaited<ReturnType<typeof categoriasArca>>['categorias'] = [];
  try {
    tabla = (await categoriasArca()).categorias;
    topes = Object.fromEntries(tabla.map((c) => [c.letra, c.ingresosBrutos]));
    const conError = (): MetricasCliente => ({ ...sinLectura(perfil, topes), ultimo_intento: intento, estado_delegacion: 'error' });

    navegador = await Arca.abrir(anotar);
    s.chrome = navegador;
    if (cancelada()) return;
    const arca = await navegador.entrarComo(s.cuit, clave, s.arca ?? undefined);
    clave = null;
    await arca.iniciarSesion();
    base = conError();

    // Los pagos van primero: traen la categoría vigente, con la que se evalúa lo facturado.
    anotar('Leyendo tu categoría y tus pagos...');
    const pagos = await arca.pagos(carpeta, !!perfil.categoria);
    if (cancelada()) return;
    perfil.categoria = pagos.datos.categoria_vigente ?? perfil.categoria;
    perfil.actividad = pagos.actividad ?? perfil.actividad;
    base = { ...conError(), pagos_arca: pagos.datos };

    anotar('Leyendo tus comprobantes emitidos...');
    const representados = await arca.abrirMisComprobantes();
    perfil.nombre = representados.find((r) => r.cuit === s.cuit)?.nombre || perfil.nombre;
    const { lista, avisos } = await arca.comprobantes(s.cuit, 'Emitidos');
    avisos.push(...pagos.avisos);
    anotar('Leyendo tus compras y gastos...');
    let recibidos: Comprobante[] | null = null;
    try {
      const r = await arca.comprobantes(s.cuit, 'Recibidos');
      recibidos = r.lista;
      avisos.push(...r.avisos);
    } catch (e) {
      if (cancelada()) return;
      avisos.push(`No se pudieron leer los Recibidos (${errorDe(e)}): el gráfico muestra solo los ingresos.`);
    }
    if (cancelada()) return;
    const emitidos = await arca.periodos(perfil, lista, carpeta, periodos);
    if (cancelada()) return;

    const f = calcularFacturacion(emitidos, recibidos);
    const p = periodo12m();
    base = {
      ...base, nombre: perfil.nombre, categoria: perfil.categoria ?? null, ...f, ...evaluar(f.facturado_12m, f.series, perfil.categoria, topes, undefined, f.facturado_365d),
      ultima_actualizacion: intento, estado_delegacion: 'activo', periodo: { desde: isoDia(p.desde), hasta: isoDia(p.hasta) },
    };
    for (const a of avisos) anotar(`⚠ ${a}`);
    s.arca = await arca.sesionAbierta();
  } catch (e) {
    error = errorDe(e);
    motivo = e instanceof ClaveRechazada ? 'clave' : e instanceof SesionVencida ? 'sesion' : undefined;
    if (motivo) s.arca = null;
  } finally {
    await navegador?.cerrar();
    s.chrome = null;
    await rm(carpeta, { recursive: true, force: true }).catch(() => undefined);
  }
  if (cancelada()) return;
  if (base) {
    if (error) base = { ...base, error };
    const ipc = await ajusteIpc().catch(() => null);
    s.resultado = { perfil, metricas: ponerAlDia(base, perfil, topes, ipc), ipc, tabla, periodos };
  }
  if (cancelada()) return;
  s.lectura = { estado: error ? 'error' : 'lista', pasos, error, motivo };
}
