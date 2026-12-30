import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MetricasCliente } from '@shared/models';
import type { EstadoLectura } from '@shared/gestor';
import { categoriasArca } from '../datos/categorias-arca';
import { fusionar, sinLectura } from '../datos/metricas';
import { CARPETA_DIAGNOSTICO, guardarSesion, sesionActual, type Sesion } from '../datos/perfil';
import { Arca, ClaveRechazada } from './bot';
import { calcularFacturacion, evaluar, isoDia, type Comprobante } from './fiscal';
import { periodo12m } from './motor';

/** Una lectura completa: entra a ARCA, baja pagos y comprobantes, y calcula las métricas. De a una por vez. */

let lectura: EstadoLectura = { estado: 'inactiva', pasos: [], error: null };
let arca: Arca | null = null;
let cancelada = false;
export const estadoLectura = () => lectura;
export const leyendo = () => lectura.estado === 'leyendo';

const anotar = (m: string) => {
  lectura.pasos.push(m);
};
const errorDe = (e: unknown) =>
  /Executable doesn't exist|channel/i.test((e as Error).message) ? 'Falta Google Chrome: instalalo y volvé a intentar.' : (e as Error).message.split('\n')[0];

export function limpiarLectura() {
  lectura = { estado: 'inactiva', pasos: [], error: null };
}

export async function cancelar(): Promise<void> {
  if (!leyendo()) return;
  cancelada = true;
  anotar('Cancelando...');
  await arca?.cerrar();
}

/** Arranca en segundo plano; el avance se consulta con `estadoLectura`. */
export function iniciar(s: Sesion): Promise<void> {
  if (leyendo()) throw new Error('Ya hay una lectura en curso: esperá a que termine.');
  if (!s.clave) throw new Error('Falta la clave fiscal: volvé a ingresarla.');
  cancelada = false;
  lectura = { estado: 'leyendo', pasos: ['Abriendo Chrome...'], error: null };
  return leer({ ...s });
}

async function leer(s: Sesion): Promise<void> {
  const intento = new Date().toISOString();
  let adentro = false;
  let base: MetricasCliente | null = null;
  let suya: Arca | null = null;
  let temporal: string | null = null;
  let final: EstadoLectura['estado'] = 'lista';
  try {
    // Las capturas para corregir el bot tienen datos personales: sin permiso van a una carpeta que se borra al terminar.
    const carpeta = s.guardar ? CARPETA_DIAGNOSTICO : (temporal = await mkdtemp(join(tmpdir(), 'gestor-metricas-')));
    if (s.guardar) await rm(carpeta, { recursive: true, force: true });
    await mkdir(carpeta, { recursive: true });

    const escalas = await categoriasArca();
    const topes = Object.fromEntries(escalas.categorias.map((c) => [c.letra, c.ingresosBrutos]));
    const conError = (): MetricasCliente => ({ ...sinLectura(s, topes), ultimo_intento: intento, estado_delegacion: 'error' });

    arca = await Arca.abrir(anotar);
    if (cancelada) return;
    suya = await arca.entrarComo(s.cuit, s.clave!, s.guardar);
    try {
      await suya.iniciarSesion();
      // Recién ahora se sabe que la clave sirve: antes no se guarda.
      adentro = true;
      base = conError();
      await guardarSesion(s);

      // Los pagos van primero: traen la categoría vigente, con la que se evalúa lo facturado.
      anotar('Leyendo tu categoría y tus pagos...');
      const pagos = await suya.pagos(carpeta, !!s.categoria);
      if (cancelada) return;
      s.categoria = pagos.datos.categoria_vigente ?? s.categoria;
      s.actividad = pagos.actividad ?? s.actividad;
      base = { ...conError(), pagos_arca: pagos.datos };

      anotar('Leyendo tus comprobantes emitidos...');
      const representados = await suya.abrirMisComprobantes();
      s.nombre = representados.find((r) => r.cuit === s.cuit)?.nombre || s.nombre;
      const { lista, avisos } = await suya.comprobantes(s.cuit, 'Emitidos');
      avisos.push(...pagos.avisos);
      anotar('Leyendo tus compras y gastos...');
      let recibidos: Comprobante[] | null = null;
      try {
        const r = await suya.comprobantes(s.cuit, 'Recibidos');
        recibidos = r.lista;
        avisos.push(...r.avisos);
      } catch (e) {
        if (cancelada) return;
        avisos.push(`No se pudieron leer los Recibidos (${errorDe(e)}): el gráfico muestra solo los ingresos.`);
      }
      if (cancelada) return;
      const emitidos = await suya.periodos(s, lista, carpeta);
      if (cancelada) return;

      const f = calcularFacturacion(emitidos, recibidos);
      const p = periodo12m();
      base = {
        ...base, nombre: s.nombre, categoria: s.categoria ?? null, ...f, ...evaluar(f.facturado_12m, f.series, s.categoria, topes, undefined, f.facturado_365d),
        ultima_actualizacion: intento, estado_delegacion: 'activo', periodo: { desde: isoDia(p.desde), hasta: isoDia(p.hasta) },
      };
      for (const a of avisos) anotar(`⚠ ${a}`);
      anotar('Listo.');
    } catch (e) {
      if (!cancelada) await suya.diagnostico(carpeta, 'diagnostico');
      throw e;
    }
  } catch (e) {
    if (cancelada) return;
    final = 'error';
    lectura.error = errorDe(e);
    if (base) base = { ...(base as MetricasCliente), error: lectura.error };
    if (e instanceof ClaveRechazada) {
      // La clave guardada dejó de servir: no se insiste con ella, para no bloquear la cuenta.
      const previa = sesionActual();
      if (previa?.cuit === s.cuit && previa.clave === s.clave) await guardarSesion({ ...previa, clave: null });
    }
  } finally {
    await suya?.cerrar();
    await arca?.cerrar();
    arca = null;
    if (temporal) await rm(temporal, { recursive: true, force: true }).catch(() => undefined);
    try {
      if (adentro && base && !cancelada) await guardarSesion({ ...s, metricas: fusionar(s.metricas, base) });
    } catch (e) {
      final = 'error';
      lectura.error = `No se pudieron guardar las métricas: ${errorDe(e)}`;
    }
    // Al final de todo: mientras diga «leyendo», no arranca otra.
    lectura.estado = cancelada ? 'cancelada' : final;
  }
}
