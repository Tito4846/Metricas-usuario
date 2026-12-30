/** Modelos compartidos entre el frontend (Angular) y el backend (Express). */

export interface Cliente {
  cuit: string;
  nombre: string;
  /** Opcional: si falta, el mail se arma para el estudio. */
  email?: string;
  /** Letra de la categoría del monotributo (A a K). Se carga en Clientes: Mis Comprobantes no la informa. */
  categoria?: string;
  /** «Servicios» o «Venta de cosas muebles». */
  actividad?: string;
  localidad?: string;
  /** AAAA-MM-DD. */
  cliente_desde?: string;
  modalidad?: 'patrocinado' | 'particular';
  /** Lo que el estudio abona por mes, en pesos. */
  abono_estudio?: number;
  superficie_m2?: number;
  /** El grupo del estudio al que pertenece: «Quincena 1». Uno solo por cliente. */
  grupo?: string;
  /** false = no se monitorea, pero sigue en la lista. */
  activo?: boolean;
}

export interface ItemComposicionDeuda {
  /** «11/2026». */
  periodo: string;
  /** «Impuesto Integrado (020)», «Jubilación (021)», «Obra Social (024)». */
  concepto: string;
  capital: number;
  intereses: number;
  total: number;
}

/** Lo que se lee en CCMA y en el Portal Monotributo. */
export interface DatosPagosArca {
  /** Si el último intento falló, los datos son los de la última lectura buena. */
  estado: 'ok' | 'sin_delegacion' | 'sin_datos' | 'error';
  mensaje_estado?: string;
  /** ISO de la última lectura buena; vacío si nunca se pudo. */
  actualizada_en: string;
  categoria_vigente: string | null;
  /** 0 si el Portal Monotributo no la mostró. */
  cuota_mensual: number;
  /** De qué se compone la cuota de este cliente, según lo que le liquidó CCMA; falta en las lecturas viejas. */
  cuota_detalle?: { concepto: string; importe: number }[];
  debito_automatico: 'SI' | 'NO' | null;
  pendiente_pago: number;
  /** Total a favor según CCMA; falta en las lecturas viejas. */
  saldo_a_favor?: number;
  /** Meses vencidos con saldo deudor, aunque sea ínfimo; para mostrar, usar `periodosAdeudados()`. */
  periodos_adeudados: number;
  composicion_deuda: ItemComposicionDeuda[];
}

/** Un cliente tal como se guarda en clientes.json, indexado por CUIT. */
export interface RegistroCliente {
  cuit: string;
  razon_social: string;
  email?: string;
  categoria_actual: string | null;
  tipo_actividad: 'servicios' | 'venta_muebles' | null;
  localidad: string | null;
  /** false = no se monitorea. */
  activo: boolean;
  estudio: {
    cliente_desde: string | null;
    modalidad: 'patrocinado' | 'particular' | null;
    abono_estudio: number | null;
    superficie_m2: number | null;
    grupo?: string;
  };
  arca: ResumenArca;
  pagos_arca?: DatosPagosArca | null;
}

/** Lo último que se sabe por ARCA: las métricas calculadas y las series mensuales. */
export interface ResumenArca {
  /** pendiente = todavía no se leyó, o la última lectura falló. */
  estado_delegacion: 'activo' | 'sin_delegacion' | 'pendiente';
  facturado_12m: number | null;
  facturado_ultimo_mes: number | null;
  tope_actual: number | null;
  porcentaje_tope: number | null;
  /** A a K, o EXCEDE_K. */
  categoria_sugerida: string | null;
  siguiente_categoria: string | null;
  margen_categoria_siguiente: number | null;
  diferencia_categoria_actual: number | null;
  margen_exclusion_365d: number | null;
  proxima_recategorizacion: Recategorizacion | null;
  nivel_riesgo: NivelRiesgo;
  series: SeriesFacturacion | null;
  ultima_actualizacion: string | null;
}

export interface EstadoSistema {
  /** Google Chrome instalado en la PC donde corre el servidor. */
  chrome: boolean;
  /** Donde se guardan las capturas (una subcarpeta por cliente). */
  carpetaSalida: string;
}

export type ArchivoReporte = 'estado' | 'grafico' | 'mail';

export interface ResultadoCliente {
  cuit: string;
  nombre: string;
  ok: boolean;
  /** Se armó con lo que se pudo leer: por qué falta la facturación. */
  parcial?: string;
  carpeta?: string;
  facturado?: string;
  categoria?: string;
  limite?: string;
  riesgo?: string;
  /** Archivos generados en la carpeta del cliente. */
  archivos?: ArchivoReporte[];
  /** Pasos que no salieron pero no impidieron el reporte. */
  avisos?: string[];
  /** A quién va el mail y con qué asunto. */
  mail?: { para: string; asunto: string };
  /** El mail guardado en Borradores de Gmail, o por qué no se pudo. */
  borrador?: BorradorGmail;
  /** Métricas leídas de la ficha (van a metricas_arca.json). */
  metricas?: MetricasCliente;
  error?: string;
}

/** Un mail guardado en Borradores de Gmail. */
export interface BorradorGmail {
  /** id del borrador en Gmail ('' si no se pudo crear). */
  id: string;
  /** Casilla en cuyos Borradores quedó. */
  cuenta: string;
  /** «De» con el que quedó el borrador (lo que Gmail dejó de verdad). */
  de?: string;
  /** Se pidió salir De otra dirección y Gmail no la aceptó. */
  aviso?: string;
  cuando: string;
  /** Si no se pudo crear, por qué. */
  error?: string;
}

/** Conexión con Gmail (GET /api/gmail/estado). */
export interface EstadoGmail {
  /** Se cargó el JSON del cliente OAuth de Google Cloud. */
  credenciales: boolean;
  /** Casillas que ya dieron el permiso para crear borradores. */
  cuentas: string[];
}

export type EstadoProceso = 'inactivo' | 'corriendo' | 'terminado' | 'error' | 'cancelado';

export interface Proceso {
  /** Id de la ejecución (fecha y hora); null si todavía no hubo ninguna. */
  id: string | null;
  estado: EstadoProceso;
  total: number;
  procesados: number;
  actual: string | null;
  log: string[];
  resultados: ResultadoCliente[];
  /** CUIT de los clientes pedidos, en orden (las ejecuciones viejas no lo tienen). */
  pedidos?: string[];
  inicio: string | null;
  fin: string | null;
  /** Gmail de quien generó el reporte: sus borradores van ahí. */
  gmail?: string;
  /** «Enviar como»: dirección (p. ej. de un grupo) con la que salen los borradores. */
  remitente?: string;
}

/** Si esa casilla puede mandar De otra dirección. ok null: no se pudo comprobar. */
export interface PermisoEnviarComo {
  ok: boolean | null;
  mensaje: string;
}

export interface SolicitudProceso {
  cuits: string[];
  /** Gmail de quien genera el reporte (tiene que estar conectado). */
  gmail?: string;
  /** «Enviar como» (opcional): tiene que estar en Gmail › Enviar como de esa casilla. */
  remitente?: string;
}

export interface ResultadoImportacion {
  agregados: string[];
  actualizados: string[];
  lista: Cliente[];
}

/** Una ejecución del historial, sin el registro ni los detalles. */
export interface ResumenEjecucion {
  id: string;
  estado: EstadoProceso;
  inicio: string | null;
  fin: string | null;
  total: number;
  listos: number;
  conError: number;
  /** Reportes listos cuyo mail no se pudo guardar en Borradores. */
  sinGuardar: number;
  clientes: { cuit: string; nombre: string; ok: boolean; facturado: number | null }[];
}

/** El mail de un cliente para verlo en la app. */
export interface MailCliente {
  para: string;
  cc: string;
  asunto: string;
  /** HTML con las imágenes adentro (data:). */
  html: string;
  /** Respaldo en texto plano. */
  texto: string;
}

// ---------- Métricas (Mis Comprobantes de ARCA) ----------

/** Un mes del historial. Las notas de crédito ya están restadas. */
export interface MesFacturado {
  /** «2026-12». */
  mes: string;
  /** «Dic 26». */
  etiqueta: string;
  /** Emitidos. */
  ingresos: number;
  /** Recibidos; 0 si no se leyeron. */
  gastos: number;
  /** La parte de los gastos que es de la actividad; el resto es personal. Falta en lecturas viejas. */
  gastos_actividad?: number;
}

export interface TotalPeriodo {
  ingresos: number;
  gastos: number;
}

export interface SeriesFacturacion {
  /** Los 12 meses calendario que terminan en el de la lectura. */
  mensual: MesFacturado[];
  /** Lo de Ene-Jun y lo de Jul-Dic dentro de ese período (puede ser de dos años). */
  semestre_1: TotalPeriodo;
  semestre_2: TotalPeriodo;
  /** Todo el período: coincide con facturado_12m. */
  anual: TotalPeriodo;
  /** Se leyeron los Recibidos. */
  con_gastos: boolean;
  /** Lo mismo, repartiendo cada comprobante entre los meses de su período. Falta en lecturas viejas. */
  devengada?: SerieDevengada;
}

export interface SerieDevengada extends Pick<SeriesFacturacion, 'mensual' | 'semestre_1' | 'semestre_2' | 'anual'> {
  /** Cuántos comprobantes traían período. Con 0, es igual a la serie por fecha. */
  con_periodo: number;
  /** Emitidos cuyo período abarca más de un mes. */
  multi_mes?: number;
  /** Emitidos cuyo período no se pudo averiguar: cuentan en su fecha de emisión. */
  sin_revisar?: number;
}

export type RiesgoSubir = 'muy bajo' | 'bajo' | 'medio' | 'alto';

/** El semestre de monotributo en curso y cómo llega el cliente al cierre. */
export interface Recategorizacion {
  /** AAAA-MM-DD. */
  inicio: string;
  cierre: string;
  dias_restantes: number;
  /** Parte del semestre que ya pasó, de 0 a 100. */
  avance: number;
  /** null si no se sabe la categoría o lo facturado. */
  estado: 'Categoría excedida' | 'En parámetro' | 'Sin categoría' | null;
  /** Lo facturado en 12 meses, dividido 12. */
  promedio_mensual: number | null;
  /** Lo que tendría facturado en 12 meses al cierre, si sigue a ese ritmo. */
  facturacion_proyectada: number | null;
  categoria_proyectada: string | null;
  /** De subir de categoría. null si ya la excedió o no se puede saber. */
  riesgo: RiesgoSubir | null;
}

/** Lo que sale de comparar lo facturado con las escalas vigentes. */
export interface Evaluacion {
  tope_actual: number | null;
  porcentaje_tope: number | null;
  /** A a K, o EXCEDE_K. */
  categoria_sugerida: string | null;
  /** La que sigue a la sugerida; null si es la K. */
  siguiente_categoria: string | null;
  /** Lo que falta para pasar el tope de la sugerida y subir a la siguiente. Nunca es negativo. */
  margen_categoria_siguiente: number | null;
  /** Tope de la categoría actual menos lo facturado: negativo = lo excedido. */
  diferencia_categoria_actual: number | null;
  /** Desde lo devengado en 365 días hasta el tope vigente de la K, el máximo del régimen. Nunca es negativo. */
  margen_exclusion_365d: number | null;
  /** La barra: la categoría que corresponde por lo facturado, sus vecinas y cuánto se avanzó dentro de ella (0 a 100). null sin lectura. */
  escala: { letra: string; anterior: string | null; siguiente: string | null; avance: number } | null;
  recategorizacion: Recategorizacion;
  nivel_riesgo: NivelRiesgo;
}

export interface IpcMensual {
  /** «2026-10». */
  mes: string;
  /** 2,17 = 2,17 %. */
  porcentaje: number;
}

/** La inflación del semestre, para estimar los topes de la próxima recategorización. */
export interface AjusteIpc {
  /** Π (1 + p/100) de los meses publicados. */
  factor_compuesto: number;
  /** Lo mismo en %, con dos decimales. */
  acumulado: number;
  /** «Jul a Oct 2026». */
  periodo: string;
  meses: IpcMensual[];
  /** ISO de la última consulta buena. */
  consultado: string;
  /** La API no respondió: son los últimos datos guardados. */
  desactualizado?: boolean;
}

export interface ComprobantesPorTipo {
  /** Código de ARCA: 11 = Factura C. */
  tipo: number;
  nombre: string;
  cantidad: number;
  /** En pesos. */
  total: number;
  /** 1 suma, -1 resta. */
  computa: 1 | -1;
}

export type NivelRiesgo = 'alto' | 'medio' | 'bajo' | 'sin_datos';
/** pendiente = todavía no se intentó leer. */
export type EstadoDelegacion = 'activo' | 'sin_delegacion' | 'error' | 'pendiente';

export interface ComprobanteReporte {
  /** AAAA-MM-DD. */
  fecha: string;
  nombre: string;
  /** «00003-00003662». */
  numero: string;
  /** En pesos; negativo si es una nota de crédito. */
  monto: number;
  /** A quién se le emitió, o quién lo emitió. */
  contraparte: string;
}

export interface ResumenQuincena {
  tipos: { nombre: string; cantidad: number }[];
  total: number;
  /** Los cinco más nuevos. */
  ultimos: ComprobanteReporte[];
}

/** La última quincena completa antes de la lectura, para el «Último reporte». */
export interface ReporteQuincenal {
  quincena: { desde: string; hasta: string };
  emitidos: ResumenQuincena;
  /** null: no se leyeron los Recibidos. */
  recibidos: ResumenQuincena | null;
}

/** Lo último que se leyó de un cliente en Mis Comprobantes. */
/** La evaluación propia es la «Publicada»: contra los topes vigentes de ARCA. */
export interface MetricasCliente extends Evaluacion {
  fuente: 'arca';
  cuit: string;
  nombre: string;
  /** Última lectura buena (ISO); null si nunca se pudo. */
  ultima_actualizacion: string | null;
  /** Última vez que se intentó, haya salido bien o no. */
  ultimo_intento: string;
  /** Id de la ejecución que lo leyó. */
  ejecucion: string | null;
  estado_delegacion: EstadoDelegacion;
  error?: string;
  /** Los 12 meses de facturado_12m (AAAA-MM-DD). */
  periodo: { desde: string; hasta: string } | null;
  facturado_12m: number | null;
  /** Lo devengado de la lectura − 365 días a la lectura. Las lecturas viejas lo traen por fecha de emisión. */
  facturado_365d: number | null;
  /** Los 12 meses que cerraron en el último semestre terminado (AAAA-MM-DD). Falta en lecturas viejas o si lo bajado no lo cubre. */
  facturado_cierre?: { cierre: string; total: number } | null;
  /** Últimos 30 días. */
  facturado_ultimo_mes: number | null;
  series: SeriesFacturacion | null;
  /** Los de los últimos 365 días. */
  comprobantes: ComprobantesPorTipo[];
  /** Falta en lecturas viejas. */
  reporte?: ReporteQuincenal;
  pagos_arca?: DatosPagosArca | null;
  /** Lo emitido en Lotes después de la lectura, que ya está sumado en lo de arriba. `total`: en pesos, con las notas de crédito restando. */
  de_lotes?: { cantidad: number; total: number };
  /** Contra los topes ajustados por el IPC del semestre. Se calcula al mostrarla; falta si no hay IPC. */
  evaluacion_proyectada?: Evaluacion | null;
  // Lo que sigue se recalcula al mostrarlo, con la categoría y las escalas de hoy.
  categoria: string | null;
}

/** La clave fiscal de un cliente: está cargada, o ARCA la rechazó. */
export type EstadoClave = 'cargada' | 'rechazada';

/** La copia de seguridad diaria. */
export interface EstadoRespaldo {
  carpeta: string;
  /** La eligió la persona; si no, es la de la app. */
  elegida: boolean;
  /** Está en el mismo disco que los datos: si se rompe, se pierden juntos. */
  en_esta_pc: boolean;
  ultima: string | null;
  error: string | null;
  copias: number;
  /** Otras unidades y carpetas en la nube que hay en la PC. */
  sugerencias: string[];
}

/** Opciones del bot de ARCA. */
export interface OpcionesArca {
  /** También se bajan los Recibidos, para mostrar los gastos. */
  recibidos: boolean;
}

/** Un contribuyente que ARCA deja elegir en Mis Comprobantes. */
export interface Representado {
  cuit: string;
  nombre: string;
}

/** El archivo único del bucket. */
export interface ArchivoMetricas {
  metadata_sync: { ultima_actualizacion: string | null; version: 1 };
  /** Indexado por CUIT (11 dígitos). */
  clientes: Record<string, MetricasCliente>;
}

/** Una fila de «Montos y categorías vigentes» de ARCA. Importes en pesos. */
export interface CategoriaArca {
  letra: string;
  ingresosBrutos: number;
  /** Tal como lo escribe ARCA: «Hasta 30 m²», «Hasta 3330 kWh». */
  superficie: string;
  energia: string;
  alquileres: number;
  precioUnitario: number;
  impuestoServicios: number;
  impuestoBienes: number;
  sipa: number;
  obraSocial: number;
  totalServicios: number;
  totalBienes: number;
}

/** Un párrafo de «Referencias» y, si la tiene, la lista que le sigue. */
export interface ReferenciaArca {
  /** El párrafo en tramos: los que tienen `enlace` son links. */
  partes: { texto: string; enlace?: string }[];
  items: string[];
}

export interface CategoriasArca {
  /** «1/08/2026»: desde cuándo rigen los valores. */
  vigenteDesde: string | null;
  categorias: CategoriaArca[];
  /** Las notas (*) (**) (***) (****) del cuadro; vacío si no se encontraron. */
  referencias: ReferenciaArca[];
  /** ISO: última vez que se leyó la página de ARCA. */
  consultada: string;
  fuente: string;
  /** Por qué no se pudo consultar ARCA (se muestran los últimos valores leídos). */
  error?: string;
}

/** En qué quedó el estudio con un cliente. Es interno: nunca sale de la app. */
export type EstadoSeguimiento = 'avisado' | 'esperando' | 'resuelto';

export type EstadoRecategorizacion = 'hecha' | 'no_hace_falta';

export interface MovimientoSeguimiento {
  id: string;
  /** ISO. */
  fecha: string;
  /** Una nota escrita a mano; vacío si fue un cambio de estado. */
  texto: string;
  /** El estado que se puso; null = se volvió a «Sin empezar». Falta en las notas. */
  estado?: EstadoSeguimiento | null;
}

export interface Seguimiento {
  estado: EstadoSeguimiento | null;
  /** Qué había para hacer cuando se marcó «Resuelto»: si aparece algo distinto, vuelve a los pendientes. */
  resuelto_por?: string[];
  /** Por cierre de semestre (AAAA-MM-DD). */
  recategorizaciones?: Record<string, { estado: EstadoRecategorizacion; fecha: string }>;
  /** Del más nuevo al más viejo. */
  movimientos: MovimientoSeguimiento[];
}
