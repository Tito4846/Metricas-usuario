import { Component, computed, inject, signal } from '@angular/core';
import { CuitPipe } from '../../core/cuit';
import { CategoriaPipe } from '../../core/categoria';
import { nombreSugerida, sinDatos } from '../../core/riesgo';
import { SesionStore } from '../../core/sesion.store';
import { Icono } from '../../ui/icono';
import { Avatar } from '../../ui/avatar';
import { ars, ars2, hace } from '../../core/formato';
import { Categorias } from '../categorias/categorias';
import { CompararTablas } from './comparar-tablas';
import { PagosArca } from './pagos-arca';
import { QueHacer } from './que-hacer';
import { ValoresMensuales } from './valores-mensuales';
import { COLORES_GRAFICO, escalaEje, etiquetasMeses, nombreSemestre, partesDelMes } from '@shared/grafico';
import type { MesFacturado, SeriesFacturacion, TotalPeriodo } from '@shared/models';

const NUM = new Intl.NumberFormat('es-AR');
const RIESGO = {
  alto: { texto: 'alto', chip: 'mal', color: 'm-rojo-t' },
  medio: { texto: 'medio', chip: 'ambar', color: 'm-ambar-t' },
  bajo: { texto: 'bajo', chip: 'ok', color: 'm-verde-t' },
  'muy bajo': { texto: 'muy bajo', chip: 'ok', color: 'm-verde-t' },
};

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
    eje: Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => tope - i * paso).map((v) => ({ texto: NUM.format(v), pos: alto(v) })),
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
  imports: [CuitPipe, CategoriaPipe, Icono, Avatar, PagosArca, QueHacer, CompararTablas, ValoresMensuales, Categorias],
  templateUrl: './mis-metricas.html',
  styleUrl: './metricas.css',
})
export class MisMetricas {
  protected readonly sesion = inject(SesionStore);
  protected readonly m = this.sesion.metricas;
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
  protected readonly limitar = (v: number) => Math.min(97, Math.max(3, v));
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
