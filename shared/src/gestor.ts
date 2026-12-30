import type { AjusteIpc, MetricasCliente } from './models';

/** De quién son las métricas. La clave nunca sale del backend: solo se avisa si está. */
export interface Perfil {
  cuit: string;
  nombre: string;
  categoria?: string;
  actividad?: string;
  /** Dio permiso y sus datos están en el disco; si no, solo en la memoria hasta cerrar la app. */
  guardado: boolean;
  /** false: ARCA la rechazó y hay que volver a ingresarla. */
  tieneClave: boolean;
}

export interface EstadoLectura {
  estado: 'inactiva' | 'leyendo' | 'lista' | 'error' | 'cancelada';
  /** Lo que va haciendo el bot. */
  pasos: string[];
  error: string | null;
}

export interface EstadoGestor {
  /** Google Chrome instalado: el bot lo necesita. */
  chrome: boolean;
  /** Las claves se cifran con Windows; en otro sistema no se pueden guardar. */
  puedeGuardar: boolean;
  perfil: Perfil | null;
  lectura: EstadoLectura;
}

export interface SolicitudEntrar {
  cuit: string;
  clave: string;
  /** El permiso para guardar los datos en esta PC. */
  guardar: boolean;
}

export interface RespuestaMetricas {
  metricas: MetricasCliente | null;
  ipc: AjusteIpc | null;
}
