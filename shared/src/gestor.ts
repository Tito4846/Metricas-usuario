import type { AjusteIpc, CategoriaArca, MetricasCliente } from './models';
import { unirPagos } from './unir-pagos';

/** Lo que la app sabe de quien la usa. */
export interface Perfil {
  cuit: string;
  nombre: string;
  categoria?: string;
  actividad?: string;
}

/** Período facturado de cada comprobante ya leído. No cambian: el celular los devuelve para no bajarlos otra vez. */
export type PeriodosLeidos = Record<string, [desde: string, hasta: string] | null>;

/** Lo ya conocido, que acelera la lectura. El servidor no lo guarda. */
export interface Conocido {
  nombre?: string;
  categoria?: string;
  actividad?: string;
  periodos?: PeriodosLeidos;
}

export interface SolicitudEntrar extends Conocido {
  cuit: string;
  clave: string;
}

export interface EstadoLectura {
  estado: 'leyendo' | 'lista' | 'error' | 'cancelada';
  /** Lo que va haciendo el bot. */
  pasos: string[];
  error: string | null;
  /** Hay que ingresar de nuevo: ARCA rechazó la clave, o se cerró su sesión. */
  motivo?: 'clave' | 'sesion';
}

export interface Resultado {
  perfil: Perfil;
  metricas: MetricasCliente;
  ipc: AjusteIpc | null;
  /** Montos vigentes de ARCA. */
  tabla: CategoriaArca[];
  periodos: PeriodosLeidos;
}

export interface RespuestaLectura {
  lectura: EstadoLectura;
  /** Solo al terminar, y si ARCA aceptó la clave. */
  resultado: Resultado | null;
}

export interface RespuestaEntrar extends RespuestaLectura {
  /** JWT: va en `Authorization: Bearer …` hasta que vence. */
  token: string;
}

/** Si la lectura nueva falló, se conserva lo último que se leyó bien. */
export function fusionar(previo: MetricasCliente | null, nuevo: MetricasCliente): MetricasCliente {
  const pagos_arca = unirPagos(previo?.pagos_arca, nuevo.pagos_arca);
  return nuevo.estado_delegacion === 'error' && previo
    ? { ...previo, ultimo_intento: nuevo.ultimo_intento, estado_delegacion: 'error', error: nuevo.error, pagos_arca }
    : { ...nuevo, pagos_arca };
}
