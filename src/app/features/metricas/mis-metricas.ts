import { Component, computed, inject, signal } from '@angular/core';
import { CuitPipe } from '../../core/cuit';
import { nombreSugerida, sinDatos } from '../../core/riesgo';
import { SesionStore } from '../../core/sesion.store';
import { Icono, type NombreIcono } from '../../ui/icono';
import { Escalera, corto } from '../../ui/escalera';
import { ars, ars2, hace } from '../../core/formato';
import { Cuentas } from '../ingreso/cuentas';
import { Categorias } from '../categorias/categorias';
import { CompararTablas } from './comparar-tablas';
import { HastaCierre } from './hasta-cierre';
import { PagosArca } from './pagos-arca';
import { QueHacer } from './que-hacer';
import { Simulador } from './simulador';
import { ValoresMensuales } from './valores-mensuales';
import { COLORES_GRAFICO, escalaEje, etiquetasMeses, nombreSemestre, partesDelMes } from '@shared/grafico';
import { avisoPagos, hayPagos } from '@shared/pagos';
import type { MesFacturado, SeriesFacturacion, TotalPeriodo } from '@shared/models';

const NUM = new Intl.NumberFormat('es-AR');
const RIESGO = {
  alto: { texto: 'alto', chip: 'mal', color: 't-mal' },
  medio: { texto: 'medio', chip: 'ambar', color: 't-ambar' },
  bajo: { texto: 'bajo', chip: 'ok', color: 't-ok' },
  'muy bajo': { texto: 'muy bajo', chip: 'ok', color: 't-ok' },
};

type Seccion = 'inicio' | 'facturacion' | 'pagos' | 'cuenta';
const SECCIONES: { id: Seccion; nombre: string; icono: NombreIcono }[] = [
  { id: 'inicio', nombre: 'Inicio', icono: 'medidor' },
  { id: 'facturacion', nombre: 'Facturación', icono: 'grafico' },
  { id: 'pagos', nombre: 'Pagos', icono: 'plata' },
  { id: 'cuenta', nombre: 'Cuenta', icono: 'ajustesPersona' },
];

type Modo = 'publicada' | 'proyectada';
type Vista = 'por_fecha' | 'devengada';
type Periodo = 'sem1' | 'sem2' | 'anual';

/** Por qué «Devengada» muestra lo mismo que «Por fecha», o qué le falta. */
export function notaDevengada(s: SeriesFacturacion): string {
  const d = s.devengada!;
  const iguales = s.mensual.every((m, i) => m.ingresos === d.mensual[i].ingresos && m.gastos === d.mensual[i].gastos);
  const n = d.sin_revisar;
  return [
    iguales && (d.con_periodo
      ? 'Las dos vistas muestran lo mismo: los comprobantes con período se emitieron en ese mismo mes.'
      : 'Sin comprobantes con período multi-mes en el archivo actual: por eso las dos vistas muestran lo mismo.'),
    n === undefined && 'Tocá «Actualizar» para buscar los períodos en ARCA.',
    !!n && `ARCA no muestra en «Comprobantes en línea» el período de ${n === 1 ? '1 comprobante: cuenta' : `${NUM.format(n)} comprobantes: cuentan`} en su fecha de emisión.`,
  ].filter(Boolean).join(' ');
}

/** Barras del gráfico: alto en % de la escala y marcas del eje. */
export function barrasDe(mensual: MesFacturado[]) {
  const partes = mensual.map(partesDelMes);
  const { tope, paso } = escalaEje(Math.max(0, ...partes.flatMap((p) => [p.emitida, p.personal + p.actividad])));
  const alto = (v: number) => (v / tope) * 100;
  const etiquetas = etiquetasMeses(mensual);
  return {
    eje: Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => tope - i * paso).map((v) => ({ valor: v, pos: alto(v) })),
    meses: mensual.map((m, i) => {
      const p = partes[i];
      const actividad = m.gastos_actividad ?? 0;
      return {
        clave: m.mes, mes: etiquetas[i], completo: m.etiqueta, emitida: alto(p.emitida), personal: alto(p.personal), actividad: alto(p.actividad),
        // El cartelito muestra el valor real, aunque sea negativo.
        titulo: `${m.etiqueta}: ${ars2(m.ingresos)}${m.gastos ? ` · Personal ${ars2(m.gastos - actividad)} · Actividad ${ars2(actividad)}` : ''}`,
      };
    }),
  };
}

/** Mis métricas: lo facturado según Mis Comprobantes contra la categoría. */
@Component({
  selector: 'app-mis-metricas',
  imports: [CuitPipe, Icono, Escalera, PagosArca, QueHacer, HastaCierre, Simulador, CompararTablas, ValoresMensuales, Categorias, Cuentas],
  templateUrl: './mis-metricas.html',
  styleUrl: './mis-metricas.css',
})
export class MisMetricas {
  protected readonly sesion = inject(SesionStore);
  protected readonly m = this.sesion.metricas;
  protected readonly SECCIONES = SECCIONES;
  protected readonly corto = corto;
  protected readonly seccion = signal<Seccion>('inicio');
  protected ir(s: Seccion) {
    this.seccion.set(s);
    scrollTo(0, 0);
  }
  private readonly avisoDePagos = computed(() => {
    const p = this.m()?.pagos_arca;
    return p && hayPagos(p) ? avisoPagos(p) : null;
  });
  protected readonly debe = computed(() => !!this.avisoDePagos() && this.avisoDePagos()!.tono !== 'ok');
  /** La cifra de cada sección. El color de la etiqueta dice cómo está; sin datos recientes, ninguno. */
  protected readonly banda = computed<{ tono: 'ok' | 'ambar' | 'mal' | ''; etiqueta: string; cifra: string; pie: string }>(() => {
    const m = this.m();
    const f12 = m?.facturado_12m;
    if (this.seccion() === 'cuenta') {
      const letra = this.sesion.perfil()?.categoria;
      return { tono: '', etiqueta: 'Tu cuenta', cifra: letra ? `Categoría ${letra}` : 'Monotributo', pie: '' };
    }
    if (this.seccion() === 'pagos') {
      const a = this.avisoDePagos();
      if (!a) return { tono: '', etiqueta: 'Lo que debés en ARCA', cifra: 'Sin datos', pie: '' };
      return { tono: a.tono, etiqueta: 'Debés en ARCA', cifra: ars2(m!.pagos_arca!.pendiente_pago), pie: a.texto };
    }
    if (m == null || f12 == null) return { tono: '', etiqueta: 'Tu facturación', cifra: 'Sin datos', pie: '' };
    if (this.seccion() === 'facturacion') return { tono: '', etiqueta: 'Facturaste en 12 meses', cifra: this.entero(f12), pie: m.tope_actual ? `El tope de tu categoría es ${this.entero(m.tope_actual)}` : '' };
    const d = m.diferencia_categoria_actual;
    if (m.categoria_sugerida === 'EXCEDE_K') return { tono: 'mal', etiqueta: 'Superaste el tope del Monotributo', cifra: this.entero(f12), pie: 'facturados en 12 meses' };
    if (d != null && d < 0) return { tono: 'mal', etiqueta: `Te pasaste de la ${m.categoria} por`, cifra: this.entero(-d), pie: `Por lo facturado te corresponde la ${nombreSugerida(m.categoria_sugerida)}` };
    const riesgo = this.cierre()?.riesgo?.chip;
    const tono = riesgo === 'mal' || riesgo === 'ambar' ? 'ambar' : riesgo ? 'ok' : '';
    if (d != null) return { tono, etiqueta: 'Todavía podés facturar', cifra: this.entero(d), pie: `sin pasarte de tu categoría, la ${m.categoria}` };
    return { tono, etiqueta: 'Todavía podés facturar', cifra: this.entero(m.margen_categoria_siguiente ?? 0), pie: `sin pasarte de la ${nombreSugerida(m.categoria_sugerida)}` };
  });
  /** La tabla de ARCA se pide recién al abrir la ventana. */
  protected readonly verMontos = signal(false);
  protected readonly ars = ars;
  protected readonly ars2 = ars2;
  protected readonly entero = (n: number) => ars(Math.round(n));
  protected readonly nombreSugerida = nombreSugerida;
  protected readonly periodo = signal<Periodo>('anual');
  protected readonly colores = COLORES_GRAFICO;
  protected readonly ayudaGrafico = 'Según Mis Comprobantes. Por fecha: cada comprobante cuenta entero en el mes en que se emitió. En los gastos, los comprobantes A y M se cuentan como Actividad y el resto como Personal.';
  protected readonly hace = hace;
  protected readonly dia = (iso: string | undefined) => (iso ? iso.split('-').reverse().join('/') : '—');
  protected readonly falta = computed(() => sinDatos(this.m(), !!this.sesion.perfil()?.categoria));
  private readonly elegido = signal<Modo>('publicada');
  protected readonly hayProyectada = computed(() => !!this.sesion.ipc() && !!this.m()?.evaluacion_proyectada);
  protected readonly modo = computed<Modo>(() => (this.hayProyectada() ? this.elegido() : 'publicada'));
  protected readonly elegirModo = (m: Modo) => this.elegido.set(m);
  /** Contra los topes vigentes, o contra los ajustados por inflación. */
  protected readonly ev = computed(() => {
    const m = this.m();
    return m && this.modo() === 'proyectada' ? { ...m, ...m.evaluacion_proyectada! } : m;
  });
  protected readonly notaIpc = computed(() => {
    const i = this.sesion.ipc();
    if (!i) return '';
    const viejo = i.desactualizado ? ` El INDEC no responde: son los datos del ${this.dia(i.consultado.slice(0, 10))}.` : '';
    return `Topes ajustados por IPC INDEC: +${i.acumulado.toLocaleString('es-AR', { minimumFractionDigits: 2 })} % acumulado (${i.periodo}). Es una estimación: los definitivos los publica ARCA.${viejo}`;
  });
  /** «Excede la D», o «En parámetro» y cuánto se avanzó dentro de la categoría que corresponde: «16 % de la F». */
  protected readonly chip = computed(() => {
    const m = this.ev();
    if (!m?.escala) return { texto: this.falta(), tono: 'info' };
    if (!m.categoria) return { texto: `Sin categoría · le corresponde la ${nombreSugerida(m.categoria_sugerida)}`, tono: 'ambar' };
    if ((m.diferencia_categoria_actual ?? 0) < 0) return { texto: `Excede la ${m.categoria}`, tono: 'mal' };
    if (m.categoria_sugerida === 'EXCEDE_K') return { texto: 'Excede la K', tono: 'mal' };
    const avance = `${Math.round(m.escala.avance)} % de la ${m.escala.letra}`;
    return { texto: m.diferencia_categoria_actual == null ? avance : `En parámetro · ${avance}`, tono: 'ok' };
  });
  /** «1 Jul» – «31 Dic» y cuánto falta. */
  protected readonly cierre = computed(() => {
    const r = this.m()?.recategorizacion;
    if (!r) return null;
    const primero = r.cierre.slice(5, 7) === '06';
    const d = r.dias_restantes;
    return { ...r, excedida: r.estado === 'Categoría excedida', riesgo: r.riesgo && this.m()!.nivel_riesgo !== 'sin_datos' ? RIESGO[r.riesgo] : null, desde: primero ? '1 Ene' : '1 Jul', hasta: primero ? '30 Jun' : '31 Dic', faltan: d === 0 ? 'cierra hoy' : d === 1 ? 'falta 1 día' : `faltan ${d} días` };
  });
  protected readonly ayudaDevengada = 'Devengada: El total de cada comprobante se reparte en partes iguales entre los meses de su período (desde / hasta). Un comprobante de $ 12.000 del 15 de enero al 15 de marzo suma $ 4.000 en enero, febrero y marzo.';
  protected readonly ayudaMargen = 'Cuánto más podés facturar hoy sin pasar el tope máximo del Monotributo (categoría K) de la última tabla publicada. Se toma lo facturado en los últimos 365 días con el criterio de devengado.';
  private readonly vistaElegida = signal<Vista>('por_fecha');
  protected readonly hayDevengada = computed(() => !!this.m()?.series?.devengada);
  protected readonly vista = computed<Vista>(() => (this.hayDevengada() ? this.vistaElegida() : 'por_fecha'));
  protected readonly elegirVista = (v: Vista) => this.vistaElegida.set(v);
  /** Los meses y totales de la vista elegida. */
  private readonly serie = computed(() => {
    const s = this.m()?.series;
    return this.vista() === 'devengada' ? s!.devengada! : s;
  });
  protected readonly notaVista = computed(() => {
    if (!this.hayDevengada()) return 'Para ver «Devengada» tocá «Actualizar»: esta lectura es anterior.';
    return this.vista() === 'devengada' ? notaDevengada(this.m()!.series!) : '';
  });
  protected readonly periodos = computed<{ id: Periodo; nombre: string; total: TotalPeriodo }[]>(() => {
    const s = this.serie();
    if (!s) return [];
    return [
      { id: 'sem1', nombre: nombreSemestre(1, s.mensual), total: s.semestre_1 },
      { id: 'sem2', nombre: nombreSemestre(2, s.mensual), total: s.semestre_2 },
      { id: 'anual', nombre: 'Anual', total: s.anual },
    ];
  });
  /** Los meses del período y la vista elegidos. */
  protected readonly mesesVista = computed(() => {
    const p = this.periodo();
    return (this.serie()?.mensual ?? []).filter((x) => p === 'anual' || (p === 'sem1') === (Number(x.mes.slice(5)) < 7));
  });
  protected readonly detalleMensual = computed(() => `${this.periodos().find((p) => p.id === this.periodo())?.nombre ?? ''} · ${this.vista() === 'devengada' ? 'Devengada' : 'Por fecha'}`);
  protected readonly barras = computed(() => barrasDe(this.mesesVista()));
}
