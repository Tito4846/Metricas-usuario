import type { AjusteIpc, Cliente, MetricasCliente } from '@shared/models';
import { topeProyectado } from '@shared/topes';
import { evaluar } from '../arca/fiscal';
import { unirPagos } from '../arca/pagos';

/** Lo que se muestra se recalcula siempre con la categoría, los topes y la inflación de hoy. */

/** Una lectura más vieja que esto ya no alcanza para decir el riesgo. */
const DIAS_LECTURA_RECIENTE = 30;

type Quien = Pick<Cliente, 'cuit' | 'nombre' | 'categoria'>;

/** Todavía sin facturación, pero con su tope y el cierre del semestre. */
export function sinLectura(c: Quien, topes: Record<string, number>, ahora = new Date()): MetricasCliente {
  return {
    fuente: 'arca', cuit: c.cuit, nombre: c.nombre, ejecucion: null, ultimo_intento: '', estado_delegacion: 'pendiente', ultima_actualizacion: null,
    periodo: null, facturado_12m: null, facturado_365d: null, facturado_ultimo_mes: null, series: null, comprobantes: [], categoria: c.categoria ?? null,
    ...evaluar(null, null, c.categoria, topes, ahora),
  };
}

/** Si la lectura nueva falló, se conserva lo último que se leyó bien. */
export function fusionar(previo: MetricasCliente | null, nuevo: MetricasCliente): MetricasCliente {
  const pagos_arca = unirPagos(previo?.pagos_arca, nuevo.pagos_arca);
  return nuevo.estado_delegacion === 'error' && previo
    ? { ...previo, ultimo_intento: nuevo.ultimo_intento, estado_delegacion: 'error', error: nuevo.error, pagos_arca }
    : { ...nuevo, pagos_arca };
}

export function ponerAlDia(m: MetricasCliente, c: Quien, topes: Record<string, number>, ipc: AjusteIpc | null, ahora = new Date()): MetricasCliente {
  const categoria = c.categoria ?? null;
  const evaluarCon = (t: Record<string, number>) => evaluar(m.facturado_12m, m.series, categoria, t, ahora, m.facturado_365d);
  const r = evaluarCon(topes);
  const reciente = !!m.ultima_actualizacion && ahora.getTime() - Date.parse(m.ultima_actualizacion) <= DIAS_LECTURA_RECIENTE * 86_400_000;
  // «Proyectada»: contra los topes vigentes multiplicados por la inflación del semestre. El margen de 365 días se mide siempre contra el vigente.
  const proyectada = ipc && m.facturado_12m != null && Object.keys(topes).length
    ? { ...evaluarCon(Object.fromEntries(Object.entries(topes).map(([l, t]) => [l, topeProyectado(t, ipc)]))), margen_exclusion_365d: r.margen_exclusion_365d }
    : null;
  return { ...m, nombre: c.nombre, categoria, ...r, nivel_riesgo: reciente ? r.nivel_riesgo : 'sin_datos', evaluacion_proyectada: proyectada };
}
