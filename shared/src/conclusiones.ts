import type { CategoriaArca, Cliente, MetricasCliente } from './models';
import { CONSECUTIVOS_GRAVES, detalleCuota, ESCALA_PERIODOS, hayPagos, periodosAdeudados, periodosBaja } from './pagos';
import { diaCierre, letraPara, periodoRecategorizacion, totalAlCierre } from './recategorizacion';

/**
 * Lo que la ficha concluye de un cliente: qué hay que hacer, cuánto pagaría en la
 * categoría que le corresponde y cuánto le queda por facturar hasta el cierre.
 */

const ARS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const pesos = (n: number) => ARS.format(n);
const nombre = (c: string) => (c === 'EXCEDE_K' ? 'fuera del régimen' : `la ${c}`);
const mayor = (a: string, b: string) => a === 'EXCEDE_K' || (b !== 'EXCEDE_K' && a > b);

/** Para juntar a los que tienen lo mismo. «lectura»: el problema es el dato, no el cliente. */
export type TemaConclusion = 'excluido' | 'sube' | 'debe' | 'compras' | 'cerca' | 'salto' | 'previo' | 'quieto' | 'favor' | 'baja' | 'lectura' | 'ok';

/** Cada tema con su nombre para los filtros, de lo más urgente a lo menos. */
export const TEMAS: { id: TemaConclusion; nombre: string }[] = [
  { id: 'excluido', nombre: 'Excluidos' }, { id: 'sube', nombre: 'Suben de categoría' }, { id: 'debe', nombre: 'Deben cuotas' }, { id: 'compras', nombre: 'Compras altas' },
  { id: 'cerca', nombre: 'Cerca del tope' }, { id: 'salto', nombre: 'Facturaron de más' }, { id: 'previo', nombre: 'Suben en el próximo cierre' },
  { id: 'quieto', nombre: 'Sin facturar' }, { id: 'favor', nombre: 'Con saldo a favor' }, { id: 'baja', nombre: 'Pueden bajar' },
];
export const PESO_TEMA: Record<TemaConclusion, number> = { ...(Object.fromEntries(TEMAS.map((t, i) => [t.id, i])) as Record<TemaConclusion, number>), lectura: 20, ok: 30 };

export interface Conclusion {
  tema: TemaConclusion;
  /** Qué pasa exactamente: cambia si la situación cambia («debe:3», «sube:E»). */
  clave: string;
  tono: 'mal' | 'ambar' | 'info' | 'ok';
  titulo: string;
  detalle: string;
  /** AAAA-MM-01: el mes en que pasaría, si se puede estimar. */
  fecha?: string;
}

/** Desde cuántas veces el promedio mensual llama la atención lo facturado en 30 días. */
const SALTO = 2;
/** Desde qué parte del tope (en %) conviene avisarle que está cerca. */
const CERCA = 90;
/** Con menos meses facturados el promedio no dice nada: recién empieza. */
const MESES_PARA_COMPARAR = 4;

/** «El semestre cierra el 31/12 (faltan 3 días) y la recategorización se hace en enero.» En enero y julio, que es ahora. */
function cuando(m: MetricasCliente, hoy: Date): string {
  const r = m.recategorizacion;
  const p = periodoRecategorizacion(hoy);
  if (p.abierto) return `${hoy.getMonth() % 6 ? 'Está cerrando' : 'Este mes se hace'} la recategorización, por los 12 meses que cerraron el ${diaCierre(p.cierre)}: confirmá ese total en ARCA.`;
  const [, mm, dd] = r.cierre.split('-');
  const falta = r.dias_restantes === 0 ? 'hoy' : r.dias_restantes === 1 ? 'falta 1 día' : `faltan ${r.dias_restantes} días`;
  return `El semestre cierra el ${dd}/${mm} (${falta}) y la recategorización se hace en ${mm === '06' ? 'julio' : 'enero'}.`;
}

/** Compras y gastos de la actividad que excluyen, como parte del tope máximo del régimen (causal de exclusión de ARCA). */
const COMPRAS = { bienes: 0.8, servicios: 0.4 };
/** Desde qué parte de ese límite se avisa. */
const COMPRAS_CERCA = 0.8;
/** Cuántos meses para adelante se mira si queda excluido. */
const MESES_PREVISION = 6;
/** Con el cierre así de cerca, ya se mira el que sigue. */
const DIAS_CIERRE_CERCA = 45;

const indiceMes = (mes: string) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1;
const NOMBRE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Cómo sigue si mantiene el ritmo de sus últimos 3 meses completos: cada mes que pasa entra uno nuevo
 * y sale el más viejo. null si no hay meses suficientes para decir algo.
 */
export function prevision(m: MetricasCliente): { ritmo: number; ultimo: number; en: (meses: number) => number; quedan: (meses: number) => number } | null {
  const serie = m.series?.mensual.slice(-12) ?? [];
  if (serie.length < 12 || serie.filter((x) => x.ingresos > 0).length < MESES_PARA_COMPARAR) return null;
  const ritmo = Math.round(serie.slice(-4, -1).reduce((a, x) => a + x.ingresos, 0) / 3);
  // El mes de la lectura está a medio hacer: se completa con el ritmo.
  const meses = serie.map((x, i) => (i === 11 ? Math.max(x.ingresos, ritmo) : x.ingresos));
  const quedan = (n: number) => meses.slice(Math.min(n, 12)).reduce((a, x) => a + x, 0);
  return { ritmo, ultimo: indiceMes(serie[11].mes), quedan, en: (n) => quedan(n) + Math.min(n, 12) * ritmo };
}

/** Lo que se ve venir y lo que ARCA cruza además del tope. Necesita la `tabla`. */
function anticipos(m: MetricasCliente, tabla: CategoriaArca[], actividad: string | undefined, yaExcluido: boolean): Conclusion[] {
  const lista: Conclusion[] = [];
  if (!tabla.length || !m.series || m.facturado_12m == null) return lista;
  const orden = porLetra(tabla);
  const maximo = orden[orden.length - 1].ingresosBrutos;
  const r = m.recategorizacion;
  const previsto = prevision(m);

  if (previsto && previsto.ritmo > 0 && !yaExcluido) {
    // La exclusión no espera al cierre: cuenta el primer mes en que se pasa.
    const cuandoPasa = r.categoria_proyectada === 'EXCEDE_K' ? -1 : Array.from({ length: MESES_PREVISION + 1 }, (_, n) => n).findIndex((n) => previsto.en(n) > maximo);
    if (cuandoPasa >= 0) {
      const cual = previsto.ultimo + cuandoPasa;
      const mes = NOMBRE_MES[cual % 12];
      lista.push({ tema: 'cerca', clave: 'exclusion', tono: 'ambar', fecha: `${Math.floor(cual / 12)}-${String((cual % 12) + 1).padStart(2, '0')}-01`, titulo: `A este ritmo quedás fuera del Monotributo en ${mes}`, detalle: `Venís facturando ${pesos(previsto.ritmo)} por mes y pasarías los ${pesos(maximo)} de tope máximo. La exclusión rige apenas se pasa, sin esperar al cierre.` });
    } else if (r.dias_restantes <= DIAS_CIERRE_CERCA) {
      const cierreQueSigue = indiceMes(r.cierre) + 6;
      const faltan = cierreQueSigue - previsto.ultimo;
      const total = previsto.en(faltan);
      const letra = letraPara(total, tabla);
      const base = [m.categoria, m.categoria_sugerida, r.categoria_proyectada].filter((x): x is string => !!x).reduce((a, b) => (mayor(b, a) ? b : a), 'A');
      const tope = orden.find((c) => c.letra === base)?.ingresosBrutos;
      if (faltan > 0 && faltan <= 12 && tope && mayor(letra, base)) {
        const porMes = Math.floor((tope - previsto.quedan(faltan)) / faltan);
        lista.push({
          tema: 'previo', clave: `previo:${letra}`, tono: 'info', titulo: `Para el cierre de ${NOMBRE_MES[cierreQueSigue % 12]} apuntás a ${nombre(letra)}`,
          detalle: `Con lo que venís facturando (${pesos(previsto.ritmo)} por mes) sumarías ${pesos(total)}.${porMes > 0 ? ` Para quedarte en la ${base}, hasta ${pesos(porMes)} por mes.` : ''}`,
        });
      }
    }
  }

  if (m.series.con_gastos) {
    const meses = m.series.mensual.slice(-12);
    const deActividad = meses.reduce((a, x) => a + (x.gastos_actividad ?? 0), 0);
    const todos = meses.reduce((a, x) => a + x.gastos, 0);
    const parte = !actividad ? null : /servic/i.test(actividad) ? COMPRAS.servicios : COMPRAS.bienes;
    const limite = parte ? parte * maximo : null;
    const regla = parte ? `${pesos(limite!)} (el ${parte * 100} % del tope máximo, por ${parte === COMPRAS.servicios ? 'servicios' : 'venta de bienes'})` : '';
    if (limite && deActividad >= limite) {
      lista.push({ tema: 'compras', clave: 'compras:limite', tono: 'mal', titulo: 'Tus compras pasaron el límite del régimen', detalle: `Recibiste facturas A y M por ${pesos(deActividad)} en 12 meses y el límite es ${regla}. Es causa de exclusión: revisá cuáles son de la actividad.` });
    } else if (limite && deActividad >= COMPRAS_CERCA * limite) {
      lista.push({ tema: 'compras', clave: 'compras:cerca', tono: 'ambar', titulo: 'Tus compras se acercan al límite del régimen', detalle: `Recibiste facturas A y M por ${pesos(deActividad)} en 12 meses y el límite es ${regla}.` });
    } else if (todos > m.facturado_12m && m.facturado_12m > 0) {
      lista.push({ tema: 'compras', clave: 'compras:mas', tono: 'ambar', titulo: 'Te facturaron más de lo que facturaste', detalle: `Tenés compras y gastos por ${pesos(todos)} contra ${pesos(m.facturado_12m)} facturados en 12 meses. ARCA cruza esos datos: conviene revisarlo.` });
    }
  }
  return lista;
}

/** Cuántos meses hace que no factura, si antes facturaba (contando el de la lectura). 0 si no aplica. */
function mesesSinFacturar(m: MetricasCliente): number {
  const serie = m.series?.mensual ?? [];
  const ultimo = [...serie].reverse().findIndex((x) => x.ingresos > 0);
  return Math.max(0, ultimo);
}

/** Lo que hay que saber del cliente, de lo más urgente a lo menos. Si no hay nada, lo dice. Con la `tabla` usa el total al cierre y los últimos 365 días. */
export function conclusiones(m: MetricasCliente, hoy = new Date(), tabla: CategoriaArca[] = [], actividad?: string): Conclusion[] {
  const lista: Conclusion[] = [];
  const { categoria } = m;
  const leido = m.facturado_12m != null;
  // Mientras se presenta, cuentan los 12 meses que cerraron, no los que llegan a hoy.
  const p = periodoRecategorizacion(hoy);
  const cerrado = p.abierto && tabla.length ? totalAlCierre(m, p.cierre) : null;
  const alCierre = cerrado?.definitivo ? cerrado.total : null;
  const sugerida = alCierre == null ? m.categoria_sugerida : letraPara(alCierre, tabla);
  /** Ya leído el cierre, lo de hoy cuenta para el que sigue. */
  const proximo = () => (alCierre != null ? 'Cuenta para el próximo cierre.' : cuando(m, hoy));
  const tope = tabla.length ? Math.max(...tabla.map((c) => c.ingresosBrutos)) : Infinity;
  const enElAnio = Math.max(m.facturado_365d ?? 0, m.facturado_12m ?? 0);
  const vieja = leido && !!m.ultima_actualizacion && hoy.getTime() - Date.parse(m.ultima_actualizacion) > 30 * 86_400_000;
  if (vieja) lista.push({ tema: 'lectura', clave: 'lectura', tono: 'ambar', titulo: 'La lectura tiene más de 30 días', detalle: 'Actualizá antes de decidir: lo que sigue puede haber cambiado.' });

  if (leido && (sugerida === 'EXCEDE_K' || enElAnio > tope)) {
    lista.push({ tema: 'excluido', clave: 'excluido', tono: 'mal', titulo: 'Superaste el tope máximo del Monotributo', detalle: `Facturaste ${pesos(enElAnio)} en 12 meses, más que el tope de la K. Hay que revisar si quedás excluido y pasás al régimen general.` });
  } else if (leido && !categoria && sugerida) {
    lista.push({ tema: 'lectura', clave: 'categoria', tono: 'ambar', titulo: `Falta tu categoría: por lo facturado te corresponde la ${sugerida}`, detalle: 'Se lee sola de ARCA al actualizar.' });
  } else if (leido && categoria && sugerida && sugerida > categoria) {
    lista.push({ tema: 'sube', clave: `sube:${sugerida}`, tono: 'mal', titulo: `Te corresponde pasar de la ${categoria} a la ${sugerida}`, detalle: alCierre != null ? `En los 12 meses que cerraron el ${diaCierre(p.cierre)} te pasaste por ${pesos(alCierre - (m.tope_actual ?? 0))} del tope de la ${categoria}. La recategorización se hace ahora.` : `Te pasaste por ${pesos(-(m.diferencia_categoria_actual ?? 0))} del tope de la ${categoria}. ${cuando(m, hoy)}` });
  } else if (leido && categoria) {
    const proyectada = m.recategorizacion.categoria_proyectada;
    if (proyectada && mayor(proyectada, categoria)) {
      lista.push({ tema: 'cerca', clave: `proyecta:${proyectada}`, tono: 'ambar', titulo: `Si seguís a este ritmo, al cierre quedás en ${nombre(proyectada)}`, detalle: `Hoy estás dentro de la ${categoria}. ${proximo()}` });
    } else if ((m.porcentaje_tope ?? 0) >= CERCA) {
      lista.push({ tema: 'cerca', clave: `cerca:${categoria}`, tono: 'ambar', titulo: `Estás cerca del tope de la ${categoria}`, detalle: `Ya usaste el ${Math.floor(m.porcentaje_tope!)} %: te quedan ${pesos(m.diferencia_categoria_actual ?? 0)}. ${proximo()}` });
    } else if (sugerida && sugerida < categoria) {
      lista.push({ tema: 'baja', clave: `baja:${sugerida}`, tono: 'info', titulo: `Por lo facturado te alcanza la ${sugerida}`, detalle: `Estás en la ${categoria}. Antes de bajar, revisá superficie, energía y alquileres. ${alCierre != null ? 'La recategorización se hace ahora.' : cuando(m, hoy)}` });
    }
  }

  const previstos = anticipos(m, tabla, actividad, lista.some((c) => c.tema === 'excluido'));
  // Si va camino a subir o a quedar afuera, no se le dice también que podría bajar.
  if (previstos.some((c) => c.tema === 'previo' || c.clave === 'exclusion')) {
    const i = lista.findIndex((c) => c.tema === 'baja');
    if (i >= 0) lista.splice(i, 1);
  }
  lista.push(...previstos);

  const promedio = m.recategorizacion?.promedio_mensual;
  const ultimo = m.facturado_ultimo_mes;
  const activos = m.series?.mensual.filter((x) => x.ingresos > 0).length ?? 0;
  if (promedio && ultimo && activos >= MESES_PARA_COMPARAR && ultimo >= SALTO * promedio) {
    const veces = (ultimo / promedio).toLocaleString('es-AR', { maximumFractionDigits: 1 });
    lista.push({ tema: 'salto', clave: `salto:${m.series?.mensual.at(-1)?.mes ?? ''}`, tono: 'ambar', titulo: 'Facturaste mucho más que lo habitual', detalle: `${pesos(ultimo)} en 30 días: ${veces} veces tu promedio mensual.` });
  }

  const quieto = leido ? mesesSinFacturar(m) : 0;
  // El mes de la lectura recién empieza: hacen falta dos completos.
  if (quieto >= 3) lista.push({ tema: 'quieto', clave: 'quieto', tono: 'info', titulo: `Hace ${quieto - 1} meses que no facturás`, detalle: 'La cuota se paga igual. Si dejaste la actividad, revisá la baja en ARCA.' });

  const pagos = m.pagos_arca;
  if (hayPagos(pagos)) {
    const debe = periodosAdeudados(pagos);
    const seguidos = periodosBaja(pagos);
    if (debe) {
      const partes = [
        `En total, ${pesos(pagos.pendiente_pago)}.`,
        seguidos >= CONSECUTIVOS_GRAVES && `Son ${seguidos} seguidos: con ${ESCALA_PERIODOS} ARCA te da de baja.`,
        pagos.debito_automatico === 'NO' && 'No tenés débito automático.',
      ];
      lista.push({ tema: 'debe', clave: `debe:${debe}`, tono: seguidos >= CONSECUTIVOS_GRAVES ? 'mal' : 'ambar', titulo: `Debés ${debe === 1 ? '1 período' : `${debe} períodos`}`, detalle: partes.filter(Boolean).join(' ') });
    }
  }

  const favor = hayPagos(pagos) ? (pagos.saldo_a_favor ?? 0) : 0;
  if (hayPagos(pagos) && pagos.cuota_mensual > 0 && favor >= pagos.cuota_mensual / 2) {
    lista.push({ tema: 'favor', clave: 'favor', tono: 'info', titulo: `Tenés ${pesos(favor)} a favor en ARCA`, detalle: periodosAdeudados(pagos) ? 'También debés períodos: revisá en CCMA si se puede usar para bajar la deuda.' : 'Revisá en CCMA si se puede usar para las próximas cuotas.' });
  }

  const orden = { mal: 0, ambar: 1, info: 2, ok: 3 };
  if (lista.length) return lista.sort((a, b) => orden[a.tono] - orden[b.tono] || PESO_TEMA[a.tema] - PESO_TEMA[b.tema]);
  if (!leido) return [];
  return [{ tema: 'ok', clave: 'ok', tono: 'ok', titulo: 'Nada urgente', detalle: `Estás dentro de tu categoría${hayPagos(pagos) ? ' y no debés cuotas' : ''}.` }];
}

/** Lo que pide hacer algo con el cliente: deja afuera lo informativo y los problemas de lectura. */
export const pendientesDe = (m: MetricasCliente, hoy = new Date(), tabla: CategoriaArca[] = [], actividad?: string): Conclusion[] =>
  conclusiones(m, hoy, tabla, actividad).filter((c) => c.tono !== 'ok' && c.tono !== 'info' && c.tema !== 'lectura');

export interface CambioCuota {
  /** 'corresponde': ya le toca. 'proyectada': si sigue a este ritmo. 'igual': no cambia. */
  motivo: 'corresponde' | 'proyectada' | 'igual';
  desde: { letra: string; importe: number };
  hasta: { letra: string; importe: number };
  /** Por mes; negativo si baja. */
  diferencia: number;
  /** Qué se contó: «Impuesto Integrado, Jubilación y Obra Social». */
  conceptos: string[];
  /** Lo provincial que paga hoy: cambia con la categoría, pero la tabla de ARCA no lo trae. */
  provincial: number;
  /** false: no se sabe qué conceptos paga, y se usó el total de la tabla. */
  segunCliente: boolean;
  /** Lo que le liquidó ARCA no coincide con la tabla de hoy (cambió la tabla o tiene un régimen propio). */
  distinta: boolean;
}

/** Cuánto paga este cliente en cada categoría, con la tabla vigente. null si no se sabe la categoría o la actividad. */
function calculadora(m: MetricasCliente, cliente: Pick<Cliente, 'actividad'> | null, tabla: CategoriaArca[]) {
  const actual = tabla.find((c) => c.letra === m.categoria);
  if (!actual || !cliente?.actividad) return null;
  const servicios = /servic/i.test(cliente.actividad);
  const detalle = hayPagos(m.pagos_arca) ? detalleCuota(m.pagos_arca) : [];
  const importe = (que: RegExp) => detalle.filter((d) => que.test(d.concepto)).reduce((a, d) => a + d.importe, 0);
  const [integrado, jubilacion, obra] = [importe(/integrado|\(020\)/i), importe(/jubilaci|\(021\)/i), importe(/obra social|\(024\)/i)];
  const liquidado = integrado + jubilacion + obra;
  const segunCliente = liquidado > 0;
  // La obra social se paga por cada persona a cargo.
  const personas = !segunCliente ? 1 : obra ? Math.max(1, Math.round(obra / actual.obraSocial)) : 0;
  const total = (c: CategoriaArca) => {
    const impuesto = !segunCliente || integrado ? (servicios ? c.impuestoServicios : c.impuestoBienes) : 0;
    return Math.round((impuesto + (!segunCliente || jubilacion ? c.sipa : 0) + personas * c.obraSocial) * 100) / 100;
  };
  return {
    actual, total, segunCliente,
    conceptos: [(!segunCliente || integrado) && 'Impuesto Integrado', (!segunCliente || jubilacion) && 'Jubilación', personas && (personas > 1 ? `Obra Social (${personas} personas)` : 'Obra Social')].filter((x): x is string => !!x),
    provincial: segunCliente ? Math.round((detalle.reduce((a, d) => a + d.importe, 0) - liquidado) * 100) / 100 : 0,
    distinta: segunCliente && Math.abs(liquidado - total(actual)) > 0.01 * total(actual),
  };
}

/**
 * La cuota de hoy contra la de la categoría que le corresponde, las dos con la tabla vigente y solo
 * con lo que ese cliente paga (un jubilado o un empleado no pagan todo). null si no se puede saber.
 */
export function cambioCuota(m: MetricasCliente, cliente: Pick<Cliente, 'actividad'> | null, tabla: CategoriaArca[]): CambioCuota | null {
  const de = (letra: string | null | undefined) => tabla.find((c) => c.letra === letra);
  const calculo = calculadora(m, cliente, tabla);
  if (!calculo || m.facturado_12m == null || !m.categoria_sugerida || m.categoria_sugerida === 'EXCEDE_K') return null;
  const proyectada = m.recategorizacion.categoria_proyectada;
  const cambia = m.categoria_sugerida !== m.categoria;
  // Si todavía entra en la suya pero va camino a una más alta, se muestra esa; de bajar, solo si tampoco se proyecta subir.
  const sube = !!proyectada && proyectada !== 'EXCEDE_K' && proyectada > m.categoria!;
  const motivo = cambia && (m.categoria_sugerida > m.categoria! || !sube) ? 'corresponde' : sube ? 'proyectada' : 'igual';
  const nueva = de(motivo === 'corresponde' ? m.categoria_sugerida : motivo === 'proyectada' ? proyectada : m.categoria);
  if (!nueva) return null;

  const { actual, total, conceptos, provincial, segunCliente, distinta } = calculo;
  const [hoy, despues] = [total(actual), total(nueva)];
  return {
    motivo, desde: { letra: actual.letra, importe: hoy }, hasta: { letra: nueva.letra, importe: despues },
    diferencia: Math.round((despues - hoy) * 100) / 100, conceptos, provincial, segunCliente, distinta,
  };
}

export interface MargenCierre {
  /** La categoría en la que entra: la suya o, si ya la pasó, la que le corresponde. */
  letra: string;
  /** Ya no entra en la suya. */
  pasada: boolean;
  /** Lo que puede facturar de acá al cierre sin pasar de esa categoría. */
  total: number;
  /** Repartido en los meses que faltan; null si falta un mes o menos. */
  porMes: number | null;
  /** AAAA-MM-DD. */
  cierre: string;
  dias: number;
  promedio: number | null;
}

/** Lo ya facturado que va a contar al cierre: los 12 meses calendario que terminan ese día. */
function contadoAlCierre(m: MetricasCliente): number {
  const indice = (mes: string) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7));
  const fin = indice(m.recategorizacion.cierre);
  return (m.series?.mensual ?? []).filter((x) => indice(x.mes) > fin - 12 && indice(x.mes) <= fin).reduce((a, x) => a + x.ingresos, 0);
}
const porLetra = <T extends { letra: string }>(tabla: T[]) => [...tabla].sort((a, b) => a.letra.localeCompare(b.letra));
/** Los meses que faltan para el cierre, con decimales. */
const mesesAlCierre = (m: MetricasCliente) => (m.recategorizacion.dias_restantes + 1) / 30.4;
/** Con un mes o menos por delante no se reparte ni se proyecta. */
const MES_LARGO = 1.2;

/**
 * Al cierre cuentan los 12 meses calendario que terminan ese día: lo más viejo ya salió de la cuenta.
 * null si no hay lectura o si ni la K alcanza.
 */
export function margenHastaCierre(m: MetricasCliente, tabla: Pick<CategoriaArca, 'letra' | 'ingresosBrutos'>[]): MargenCierre | null {
  if (!m.series || m.facturado_12m == null) return null;
  const r = m.recategorizacion;
  const contado = contadoAlCierre(m);
  const orden = porLetra(tabla);
  const propia = orden.find((c) => c.letra === m.categoria);
  const entra = propia && contado <= propia.ingresosBrutos ? propia : orden.find((c) => c.ingresosBrutos >= contado);
  if (!entra) return null;
  const total = Math.round((entra.ingresosBrutos - contado) * 100) / 100;
  const meses = mesesAlCierre(m);
  return { letra: entra.letra, pasada: !!propia && entra !== propia, total, porMes: meses > MES_LARGO ? Math.floor(total / meses) : null, cierre: r.cierre, dias: r.dias_restantes, promedio: r.promedio_mensual };
}

export interface Simulacion {
  /** Lo que contaría al cierre con esa factura. */
  total: number;
  /** De ese total, lo que se supone que va a facturar además. */
  habitual: number;
  /** La categoría contra la que se compara: la suya o, si no se sabe, la que le corresponde sin la factura. */
  actual: string;
  /** La que le correspondería sin la factura. */
  sin: string;
  /** La que le correspondería con la factura (o EXCEDE_K). */
  con: string;
  /** La factura lo hace subir. */
  sube: boolean;
  /**
   * La exclusión no espera al cierre: se mide cada día, por los últimos 365.
   * 'ya': hoy supera el tope máximo sin la factura. 'factura': lo supera por ella.
   */
  excluido: 'ya' | 'factura' | null;
  /** Lo que quedaría hasta el tope de la suya o, si la pasa, de la nueva. null fuera del régimen. */
  queda: number | null;
  cuota: { hoy: number; nueva: number; diferencia: number } | null;
}

/** Lo que factura por costumbre de acá al cierre; 0 si falta un mes o menos. */
export const habitualAlCierre = (m: MetricasCliente): number => (mesesAlCierre(m) > MES_LARGO ? Math.round((m.recategorizacion.promedio_mensual ?? 0) * mesesAlCierre(m)) : 0);

/** «¿Y si le hago una factura de…?»: en qué categoría quedaría al cierre y cuánto pagaría. */
export function simular(m: MetricasCliente, cliente: Pick<Cliente, 'actividad'> | null, tabla: CategoriaArca[], monto: number, conHabitual: boolean): Simulacion | null {
  if (!m.series || m.facturado_12m == null || !tabla.length || !(monto > 0)) return null;
  const orden = porLetra(tabla);
  const habitual = conHabitual ? habitualAlCierre(m) : 0;
  const base = contadoAlCierre(m) + habitual;
  const total = Math.round((base + monto) * 100) / 100;
  const letra = (n: number) => orden.find((c) => c.ingresosBrutos >= n)?.letra ?? 'EXCEDE_K';
  const [sin, con] = [letra(base), letra(total)];
  const actual = m.categoria ?? sin;
  const pasa = mayor(con, actual);
  const maximo = orden[orden.length - 1].ingresosBrutos;
  const ultimoAnio = m.facturado_365d ?? m.facturado_12m;
  const excluido = ultimoAnio > maximo ? 'ya' : ultimoAnio + monto > maximo ? 'factura' : null;
  const queda = excluido ? undefined : orden.find((c) => c.letra === (pasa ? con : actual));
  const calculo = calculadora(m, cliente, tabla);
  const [hoy, nueva] = calculo && queda ? [calculo.total(calculo.actual), calculo.total(queda)] : [0, 0];
  return {
    total, habitual, actual, sin, con, sube: pasa && con !== sin, excluido,
    queda: queda ? Math.round((queda.ingresosBrutos - total) * 100) / 100 : null,
    cuota: calculo && queda ? { hoy, nueva, diferencia: Math.round((nueva - hoy) * 100) / 100 } : null,
  };
}

/** Lo que paga hoy y lo que pagaría en esa categoría, sin lo provincial. null si no se puede saber. */
export function cuotaEn(m: MetricasCliente, cliente: Pick<Cliente, 'actividad'> | null, tabla: CategoriaArca[], letra: string | null): { nueva: number; diferencia: number } | null {
  const calculo = calculadora(m, cliente, tabla);
  const destino = tabla.find((c) => c.letra === letra);
  if (!calculo || !destino) return null;
  const nueva = calculo.total(destino);
  return { nueva, diferencia: Math.round((nueva - calculo.total(calculo.actual)) * 100) / 100 };
}
