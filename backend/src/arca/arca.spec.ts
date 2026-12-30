import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { leerComprobantes, numero } from './comprobantes';
import type { MetricasCliente } from '@shared/models';
import { calcularFacturacion, evaluar, quincenaAnterior, semestre } from './fiscal';
import { periodoDelTexto, ponerPeriodos } from './periodos';
import { calcularSituacionMonotributo, periodo12m, periodo365d, periodosDescarga } from './motor';

const CAB = '"Fecha de Emisión";"Tipo de Comprobante";"Punto de Venta";"Número Desde";"Número Hasta";"Cód. Autorización";"Tipo Doc. Receptor";"Nro. Doc. Receptor";"Denominación Receptor";"Tipo Cambio";"Moneda";"Imp. Neto Gravado Total";"Imp. Total"';
const fila = (f: string, t: string, total: string, moneda = 'PES', tc = '1,00') => `${f};${t};1;10;10;7;80;20111111112;"PEREZ; ""JUAN""";${tc};${moneda};;${total}`;
const HOY = new Date(2026, 11, 15);
const csv = (...f: string[]) => Buffer.from('﻿' + [CAB, ...f].join('\r\n'));

/** Un .zip de un solo archivo, con su directorio central. */
function zip(nombre: string, datos: Buffer): Buffer {
  const d = deflateRawSync(datos);
  const n = Buffer.from(nombre);
  const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50); l.writeUInt16LE(8, 8); l.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(datos.length, 24); c.writeUInt16LE(n.length, 28);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([l, n, d, c, n, e]);
}

describe('leerComprobantes', () => {
  it('lee las columnas por su título, con comillas y en .zip', () => {
    const datos = csv(fila('2026-12-01', '11', '1234,56'), fila('01/11/2026', '19 - Factura E', '100,00', 'DOL', '1050,50'));
    for (const a of [datos, zip('Emitidos.csv', datos)]) {
      const r = leerComprobantes(a);
      expect(r).toHaveLength(2);
      expect(r[0]).toMatchObject({ tipo: 11, total: 1234.56, tipoCambio: 1 });
      expect(r[1]).toMatchObject({ tipo: 19, total: 100, tipoCambio: 1050.5 });
    }
    expect(leerComprobantes(csv())).toEqual([]);
  });
  it('falla en vez de inventar', () => {
    expect(() => leerComprobantes(Buffer.from('hola;chau\n1;2'))).toThrow(/cambió/);
    expect(() => leerComprobantes(csv(fila('2026-12-01', '11', 'abc')))).toThrow(/importe/);
    expect(leerComprobantes(csv(fila('2026-12-01', '11', '10', 'PES', '')))[0].tipoCambio).toBe(1);
    // Ya está en pesos: el tipo de cambio de la fila no se aplica.
    expect(leerComprobantes(csv(fila('2026-12-01', '19', '10', 'PES', '1050,50')))[0].tipoCambio).toBe(1);
  });
  it('entiende los formatos de importe', () => {
    expect([numero('1.234.567,89'), numero('1234.56'), numero('-5,5'), numero('1.234.567')]).toEqual([1234567.89, 1234.56, -5.5, 1234567]);
  });
});

describe('calcularFacturacion', () => {
  it('resta las notas de crédito y suma todo lo demás', () => {
    const r = calcularFacturacion(leerComprobantes(csv(
      fila('2026-12-01', '11', '1000,10'), fila('2026-11-20', '12', '100,20'), fila('2026-06-01', '15', '50,00'),
      fila('2026-06-02', '19', '10,00', 'DOL', '1000'), fila('2026-12-02', '13', '200,00'), fila('2026-06-03', '21', '1,00', 'DOL', '1000'),
      fila('2026-06-04', '20', '99,00'), fila('2025-12-14', '11', '7777,00'), fila('2026-12-16', '11', '8888,00'),
    )), null, HOY);
    expect(r.facturado_12m).toBe(1000.1 + 100.2 + 50 + 10000 - 200 - 1000 + 99);
    expect(r.facturado_ultimo_mes).toBe(900.3);
    expect(r.comprobantes.find((x) => x.tipo === 20)).toMatchObject({ computa: 1, total: 99 });
    expect(r.series.mensual).toHaveLength(12);
    expect(r.series).toMatchObject({ anual: { ingresos: r.facturado_12m, gastos: 0 }, semestre_1: { ingresos: 9149 }, semestre_2: { ingresos: 900.3 }, con_gastos: false });
    expect(r.series.mensual.at(-1)).toEqual({ mes: '2026-12', etiqueta: 'Dic 26', ingresos: 800.1, gastos: 0, gastos_actividad: 0 });
  });
  it('los Recibidos son los gastos y no cambian lo facturado', () => {
    const r = calcularFacturacion(leerComprobantes(csv(fila('2026-03-01', '11', '500,00'))), leerComprobantes(csv(fila('2026-03-05', '6', '80,00'), fila('2026-07-20', '1', '30,00'), fila('2026-03-06', '8', '10,00'))), HOY);
    expect(r.facturado_12m).toBe(500);
    expect(r.series).toMatchObject({ con_gastos: true, anual: { gastos: 100 }, semestre_1: { gastos: 70 }, semestre_2: { gastos: 30 } });
    // La A es de la actividad; las B, personales.
    expect(r.series.mensual.map((m) => m.gastos_actividad).filter(Boolean)).toEqual([30]);
  });
  it('el acumulado son los 12 meses calendario; los 365 días van aparte', () => {
    const r = calcularFacturacion(leerComprobantes(csv(fila('2025-12-14', '11', '7,00'), fila('2025-12-15', '11', '100,00'), fila('2025-12-31', '11', '200,00'), fila('2026-12-15', '11', '50,00'))), null, HOY);
    expect(r).toMatchObject({ facturado_12m: 50, facturado_365d: 350, series: { anual: { ingresos: 50 }, semestre_2: { ingresos: 50 } } });
    expect([r.series.mensual[0], r.series.mensual[11]]).toMatchObject([{ mes: '2026-01', ingresos: 0 }, { mes: '2026-12', ingresos: 50 }]);
    expect(r.comprobantes[0]).toMatchObject({ cantidad: 3, total: 350 });
  });
  it('en enero y julio trae también los 12 meses que cerraron, mientras lo bajado los cubra', () => {
    const lista = leerComprobantes(csv(fila('2025-12-31', '11', '7,00'), fila('2026-01-01', '11', '100,00'), fila('2026-12-31', '11', '50,00'), fila('2027-01-02', '11', '900,00')));
    const al = (a: number, m: number, d: number) => calcularFacturacion(lista, null, new Date(a, m, d)).facturado_cierre;
    expect(al(2027, 0, 12)).toEqual({ cierre: '2026-12-31', total: 150 });
    expect(al(2027, 1, 10)).toEqual({ cierre: '2026-12-31', total: 150 });
    expect(al(2027, 3, 10)).toBeNull();
    expect(calcularFacturacion(lista, null, HOY).facturado_cierre).toBeNull();
  });
  it('las notas de crédito MiPyME restan', () => {
    const r = calcularFacturacion(leerComprobantes(csv(fila('2026-06-01', '211', '1000,00'), fila('2026-06-02', '213', '300,00'), fila('2026-06-02', '203', '50,00'), fila('2026-06-02', '208', '50,00'))), null, HOY);
    expect(r.facturado_12m).toBe(600);
    expect(r.comprobantes.find((x) => x.tipo === 213)).toMatchObject({ computa: -1 });
  });
  it('los períodos: 12 meses calendario, y 365 días para bajar', () => {
    expect(periodo12m(HOY)).toEqual({ desde: new Date(2026, 0, 1), hasta: HOY });
    expect(periodo12m(new Date(2026, 2, 31)).desde).toEqual(new Date(2025, 3, 1));
    expect(periodo365d(HOY)).toEqual({ desde: new Date(2025, 11, 15), hasta: HOY });
  });
});

describe('gráfico devengado', () => {
  const leer = (...f: [string, string, string, string, string][]) =>
    leerComprobantes(Buffer.from(['Fecha;Tipo;Número Desde;Número Hasta;Tipo Cambio;Imp. Total;Fecha Desde;PERÍODO HASTA', ...f.map(([e, t, total, d, h]) => `${e};${t};10;10;1;${total};${d};${h}`)].join('\n')));
  const meses = (r: ReturnType<typeof calcularFacturacion>) => Object.fromEntries(r.series.devengada!.mensual.filter((m) => m.ingresos).map((m) => [m.mes, m.ingresos]));
  it('reparte en partes iguales, resta las NC y deja lo que no tiene período en su fecha', () => {
    const r = calcularFacturacion(leer(
      ['20/03/2026', '11', '12.000,00', '15/01/2026', '15/03/2026'], ['2026-03-21', '13', '300,00', '2026-01-15', '2026-03-15'],
      ['2026-05-02', '11', '70,00', '', ''], ['2026-06-02', '11', '50,00', '2026-06-30', '2026-06-01'],
    ), null, HOY);
    expect(meses(r)).toEqual({ '2026-01': 3900, '2026-02': 3900, '2026-03': 3900, '2026-05': 70, '2026-06': 50 });
    expect(r.series.devengada).toMatchObject({ con_periodo: 2, multi_mes: 2, sin_revisar: 0, anual: { ingresos: 11820 }, semestre_1: { ingresos: 11820 }, semestre_2: { ingresos: 0 } });
    expect(r.series.mensual[2]).toMatchObject({ mes: '2026-03', ingresos: 11700 });
  });
  it('trae lo emitido antes de la ventana y corta lo que cae afuera, sin tocar lo facturado', () => {
    const r = calcularFacturacion(leer(['2025-11-10', '11', '400,00', '2025-11-01', '2026-02-28'], ['2026-12-01', '11', '300,00', '2026-12-01', '2027-02-28']), null, HOY);
    expect(meses(r)).toEqual({ '2026-01': 100, '2026-02': 100, '2026-12': 100 });
    // Margen: de la primera, un mes de cuatro es anterior y de diciembre quedan 17 días de 31; de la segunda, 15 de 31 días de un mes.
    expect(r).toMatchObject({ facturado_12m: 300, facturado_365d: Math.round((200 + (100 * 17) / 31 + (100 * 15) / 31) * 100) / 100 });
  });
  it('los 365 días del margen van por período: lo emitido adentro con período anterior no cuenta', () => {
    const r = calcularFacturacion(leer(['2025-12-20', '11', '600,00', '2025-12-14', '2025-12-14'], ['2025-12-10', '11', '40,00', '2025-12-15', '2025-12-15'], ['2026-03-01', '11', '50,00', '', ''], ['2026-03-01', '13', '5,00', '2026-03-01', '2026-03-31']), null, HOY);
    expect(r.facturado_365d).toBe(85);
  });
  it('con las columnas de hoy de ARCA no hay período: es igual a la de por fecha', () => {
    const { devengada, con_gastos: _, ...porFecha } = calcularFacturacion(leerComprobantes(csv(fila('2026-03-01', '11', '500,00'))), null, HOY).series;
    expect(devengada).toEqual({ ...porFecha, con_periodo: 0, multi_mes: 0, sin_revisar: 1 });
  });
  it('«Número Desde / Hasta» es el número de comprobante, no el período', () => {
    const [c] = leerComprobantes(csv(fila('2026-03-01', '11', '500,00')));
    expect(c).toMatchObject({ puntoVenta: 1, numero: 10 });
    expect('periodo' in c).toBe(false);
  });
  it('toma el período del PDF y no acepta uno ajeno', () => {
    const t = 'FACTURA\nPunto de Venta: 00001 Comp. Nro: 00000010\nCUIT: 20111111112\nPeríodo Facturado Desde: 01/11/2025 Hasta: 28/02/2026 Fecha de Vto. para el pago: 10/03/2026';
    expect(periodoDelTexto(t, '20111111112', 10)).toEqual(['2025-11-01', '2026-02-28']);
    expect(periodoDelTexto('CUIT 20-11111111-2 Nro 00000010', '20111111112', 10)).toBeNull();
    expect(() => periodoDelTexto(t, '20222222223', 10)).toThrow(/CUIT/);
    expect(() => periodoDelTexto(t, '20111111112', 11)).toThrow(/otro comprobante/);
    expect(() => periodoDelTexto(t.replace('28/02', 'xx'), '20111111112', 10)).toThrow(/no se entendió/);
    const lista = leerComprobantes(csv(fila('2026-03-01', '11', '400,00')));
    const r = calcularFacturacion(ponerPeriodos(lista, { '11-1-10': ['2025-11-01', '2026-02-28'] }), null, HOY);
    expect(meses(r)).toEqual({ '2026-01': 100, '2026-02': 100 });
    expect(ponerPeriodos(lista, { '11-1-10': null })[0].periodo).toBeNull();
  });
  it('se bajan 14 meses en dos consultas seguidas, de hasta un año', () => {
    expect(periodosDescarga(HOY)).toEqual([{ desde: new Date(2025, 11, 15), hasta: HOY }, { desde: new Date(2025, 9, 15), hasta: new Date(2025, 11, 14) }]);
    expect(periodosDescarga(new Date(2026, 3, 30))[1].desde).toEqual(new Date(2025, 1, 28));
  });
});

describe('evaluar', () => {
  const T = { A: 100, B: 200, C: 300, H: 800, I: 900, K: 1000 };
  const ev = (f: number | null, c: string | null, hoy = HOY) => evaluar(f, null, c, T, hoy);
  it('asigna el riesgo según el consumo del tope y la categoría proyectada', () => {
    expect([ev(79.9, 'A'), ev(80, 'A'), ev(100, 'A'), ev(720, 'H'), ev(null, 'A'), ev(50, null)].map((x) => x.nivel_riesgo)).toEqual(['bajo', 'medio', 'alto', 'alto', 'sin_datos', 'sin_datos']);
    // Proyectar una categoría más baja no es riesgo; una más alta, sí (el 1° de julio falta todo el semestre).
    const baja = ev(50, 'C');
    expect([baja.recategorizacion.categoria_proyectada, baja.nivel_riesgo]).toEqual(['A', 'bajo']);
    const alta = ev(75, 'A', new Date(2026, 6, 1));
    expect([alta.recategorizacion.categoria_proyectada, alta.nivel_riesgo]).toEqual(['B', 'medio']);
  });
  it('calcula los márgenes y la próxima recategorización', () => {
    expect(ev(150.5, 'A')).toMatchObject({
      categoria_sugerida: 'B', siguiente_categoria: 'C', margen_categoria_siguiente: 49.5, diferencia_categoria_actual: -50.5, margen_exclusion_365d: 849.5, escala: { letra: 'B', anterior: 'A', siguiente: 'C', avance: 50.5 },
      recategorizacion: { inicio: '2026-07-01', cierre: '2026-12-31', estado: 'Categoría excedida', promedio_mensual: 12.54, categoria_proyectada: 'B' },
    });
    expect(ev(1200, 'K')).toMatchObject({ categoria_sugerida: 'EXCEDE_K', siguiente_categoria: null, margen_categoria_siguiente: 0, margen_exclusion_365d: 0, escala: { letra: 'K', siguiente: null, avance: 100 } });
    expect(ev(150.5, null)).toMatchObject({ categoria_sugerida: 'B', diferencia_categoria_actual: null, recategorizacion: { estado: 'Sin categoría' } });
    expect(ev(null, 'A')).toMatchObject({ margen_categoria_siguiente: null, escala: null, recategorizacion: { facturacion_proyectada: null, categoria_proyectada: null } });
  });
  it('da lo mismo que la ficha de referencia: excede la D y cae en la E', () => {
    const topes = { A: 12009410.45, B: 17595182.74, C: 24670494.31, D: 30628651.43, E: 36028231.33, F: 45151659.41, G: 53995798.87, H: 81924660.37, I: 91699761.9, J: 105012519.2, K: 126610838.75 };
    expect(evaluar(34309495.71, null, 'D', topes, new Date(2026, 11, 16), 35265771.71)).toMatchObject({
      margen_categoria_siguiente: 1718735.62, diferencia_categoria_actual: -3680844.28, margen_exclusion_365d: 91345067.04,
      escala: { letra: 'E', anterior: 'D', siguiente: 'F', avance: 68.17 }, recategorizacion: { dias_restantes: 15, estado: 'Categoría excedida', categoria_proyectada: 'E' },
    });
  });
  it('riesgo de subir según el avance dentro de la categoría actual', () => {
    const r = (f: number | null, c: string | null) => ev(f, c).recategorizacion.riesgo;
    expect([r(120, 'C'), r(61, 'A'), r(140, 'B'), r(87, 'A'), r(92, 'A'), r(98, 'A'), r(101, 'A'), r(null, 'A'), r(50, null)]).toEqual(['muy bajo', 'muy bajo', 'muy bajo', 'bajo', 'medio', 'alto', null, null, null]);
  });
  it('cierra el 30 de junio o el 31 de diciembre', () => {
    expect([new Date(2026, 5, 30, 23, 30), new Date(2026, 6, 1), new Date(2026, 0, 1), new Date(2026, 11, 15, 8), new Date(2026, 11, 31, 10)].map((d) => semestre(d)).map((s) => [s.inicio, s.cierre, s.dias_restantes, s.avance])).toEqual([
      ['2026-01-01', '2026-06-30', 0, 100], ['2026-07-01', '2026-12-31', 183, 0], ['2026-01-01', '2026-06-30', 180, 0], ['2026-07-01', '2026-12-31', 16, 91.3], ['2026-07-01', '2026-12-31', 0, 100],
    ]);
  });
});

describe('calcularSituacionMonotributo', () => {
  it('va del CSV a los tres cuadros y falla si cambian las columnas', () => {
    const T = Object.fromEntries([...'ABCDEFGHIJK'].map((l, i) => [l, { tope_ingresos: (i + 1) * 1000 }]));
    const r = calcularSituacionMonotributo(csv(fila('2026-03-10', '11', '2400,00'), fila('2026-08-10', '13', '300,00')).toString(), 'B', T, '', HOY);
    expect(r).toMatchObject({ facturado_12m: 2100, estado_tope: 'Excede la categoría', categoria_sugerida: 'C', siguiente_categoria: 'D', margen_hasta_siguiente: 900, grafico_por_fecha: { resumen_periodos: { semestre_1: { ingresos: 2400 }, semestre_2: { ingresos: -300 } } }, cierre_semestre: '31/12/2026', nivel_riesgo: 'alto' });
    expect(() => calcularSituacionMonotributo('Otra;Cosa\n1;2', 'B', T)).toThrow(/cambió/);
  });
});
