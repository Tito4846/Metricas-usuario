import { describe, expect, it } from 'vitest';
import type { CategoriaArca, MetricasCliente } from '@shared/models';
import { avancePagos, avisoPagos, desgloseDeuda, detalleCuota, deudaPorAnio, fechaPagos, hayPagos, mesesBaja, mesesDeuda, partesDeuda, periodosAdeudados, periodosBaja, tiposDeuda } from '../../../shared/src/pagos';
import { actividadDe, categoriaDeJson, categoriaPorCuota, contarPeriodos, leerCcma, leerMonotributo, pagosVacios, periodoDe, unirPagos } from './pagos';

const CAB = ['', 'Detalle', 'Período', 'Impuesto', 'Concepto', 'Subcpto', 'Descripción', 'Fecha Movimiento', 'Debe', 'Haber', 'Saldo'];
/** Como las escribe CCMA: después de cada movimiento hay una fila oculta, y cada impuesto cierra con su saldo. */
const mov = (periodo: string, imp: string, sub: string, detalle: string, fecha: string, debe: string, haber = '') => [['\u00a0', '', periodo, imp, '019', sub, detalle, fecha, debe, haber, '\u00a0'], ['(1.00)', '12331']];
const saldo = (periodo: string, monto: string) => ['', '', periodo, '', '', '', 'Saldo', '16/12/2026', '', '', monto];
const total = (deudor: string, acreedor = '0.00') => `Total Saldo Deudor:\n${deudor}\t\nTotal Saldo Acreedor:\n${acreedor}\nObligación Mensual: 1.00`;
const HOY = new Date(2026, 11, 16, 15);
const item = (periodo: string) => ({ periodo, concepto: 'x', capital: 1, intereses: 0, total: 1 });
const DIC = [...mov('12/2026', '020', '019', 'Obligacion Mensual Monot.', '21/12/2026', '55,857.73'), saldo('12/2026', '(55,857.73)'), ...mov('12/2026', '5095', '019', 'Obligacion Ingresos Brutos Buenos Aires', '21/12/2026', '53,850.00'), saldo('12/2026', '(53,850.00)')];
const NOV = [...mov('11/2026', '020', '019', 'Obligacion Mensual Monot.', '20/11/2026', '55,857.73'), ...mov('11/2026', '020', '051', 'Intereses Resarcitorios Monot.', '16/12/2026', '1,331.28'), saldo('11/2026', '(57,189.01)')];
const OCT = [...mov('10/2026', '020', '019', 'Obligacion Mensual Monot.', '20/10/2026', '1,000.00'), ...mov('10/2026', '020', '019', 'Pago Obligacion Mensual Monot.', '08/10/2026', '', '1,000.00'), saldo('10/2026', '0.00')];
const SEP = [...mov('09/2026', '021', '019', 'Obligacion Mensual Auton./Monot.', '21/09/2026', '100.00'), ...mov('09/2026', '021', '019', 'Pago', '22/09/2026', '', '100.00'), ...mov('09/2026', '021', '052', 'Intereses Capitaliz. Monot.', '22/09/2026', '9.50'), saldo('09/2026', '(9.50)')];

describe('CCMA', () => {
  it('lee los movimientos y cuenta los meses vencidos', () => {
    const r = leerCcma([[CAB, ...DIC, ...NOV, ...OCT, ...SEP]], total('166,906.24'), HOY);
    expect(r).toMatchObject({ pendiente_pago: 166906.24, periodos_adeudados: 2, cuota: 109707.73, integrado: 55857.73 });
    expect(r!.cuota_detalle).toEqual([{ concepto: 'Impuesto Integrado (020)', importe: 55857.73 }, { concepto: 'Ingresos Brutos Buenos Aires (5095)', importe: 53850 }]);
    expect(r!.composicion_deuda).toEqual([
      { periodo: '12/2026', concepto: 'Impuesto Integrado (020)', capital: 55857.73, intereses: 0, total: 55857.73 },
      { periodo: '12/2026', concepto: 'Ingresos Brutos Buenos Aires (5095)', capital: 53850, intereses: 0, total: 53850 },
      { periodo: '11/2026', concepto: 'Impuesto Integrado (020)', capital: 55857.73, intereses: 1331.28, total: 57189.01 },
      { periodo: '09/2026', concepto: 'Jubilación (021)', capital: 0, intereses: 9.5, total: 9.5 },
    ]);
  });
  it('junta las páginas sin repetir meses, y el total puede no incluir el mes sin vencer', () => {
    const r = leerCcma([[CAB, ...DIC, ...NOV], [CAB, ...NOV, ...SEP]], total('57,198.51'), HOY);
    expect(r).toMatchObject({ pendiente_pago: 57198.51, periodos_adeudados: 2 });
    expect(r!.composicion_deuda).toHaveLength(2);
  });
  it('el total puede incluir lo que vence hoy y no lo del mismo mes que vence después', () => {
    // El caso real: Autónomos de diciembre vence en enero y ARCA todavía no lo suma.
    const AUT = [...mov('12/2026', 'AUT', '019', 'Obligacion Mensual Autonomo.', '07/01/2027', '163,025.52'), saldo('12/2026', '(163,025.52)')];
    const r = leerCcma([[CAB, ...DIC, ...AUT, ...NOV]], total('166,896.74', '2.02'), new Date(2026, 11, 21, 15));
    expect(r).toMatchObject({ pendiente_pago: 166896.74, periodos_adeudados: 1 });
    expect(r!.composicion_deuda.map((d) => d.concepto)).toEqual(['Impuesto Integrado (020)', 'Ingresos Brutos Buenos Aires (5095)', 'Impuesto Integrado (020)']);
    expect(leerCcma([[CAB, ...DIC, ...AUT, ...NOV]], total('329,922.26'), new Date(2026, 11, 21, 15))!.composicion_deuda).toHaveLength(4);
  });
  it('descuenta del capital los ajustes y pagos a cuenta, no de los intereses', () => {
    const r = leerCcma([[CAB, ...mov('09/2026', '021', '019', 'Obligacion Mensual Auton./Monot.', '21/09/2026', '100.00'), ...mov('09/2026', '021', '078', 'Pago ajustes', '22/09/2026', '', '30.00'), ...mov('09/2026', '021', '027', 'Pago a cuenta', '22/09/2026', '', '20.00'), ...mov('09/2026', '021', '051', 'Intereses', '22/09/2026', '5.00'), saldo('09/2026', '(55.00)')]], total('55.00', '2.50'), HOY);
    expect(r).toMatchObject({ pendiente_pago: 55, saldo_a_favor: 2.5, composicion_deuda: [{ capital: 50, intereses: 5, total: 55 }] });
  });
  it('no usa números que no cierran', () => {
    expect(() => leerCcma([[CAB, ...NOV]], total('999,999.00'), HOY)).toThrow(/1 meses.*57\.189,01.*999\.999,00/);
    expect(() => leerCcma([[CAB, ...NOV.slice(0, -1), saldo('11/2026', '(1.00)')]], total('1.00'), HOY)).toThrow(/no dan el saldo/);
    expect(() => leerCcma([], total('10.00'), HOY)).toThrow(/no se usan/);
  });
  it('solo dice que no hay deuda si ARCA lo muestra', () => {
    expect(leerCcma([[CAB, ...OCT]], total('0.00', '5.00'), HOY)).toMatchObject({ pendiente_pago: 0, periodos_adeudados: 0, cuota: 1000 });
    expect(leerCcma([], 'Bienvenido', HOY)).toBeNull();
  });
  it('cuenta los meses distintos', () => {
    expect([contarPeriodos(['12/2025', '01/2026', '01/2026'].map(item)), contarPeriodos([])]).toEqual([2, 0]);
    expect(['1/2026', '2026-01', '13/2026', 'Total'].map(periodoDe)).toEqual(['01/2026', '01/2026', null, null]);
  });
});

describe('Portal Monotributo', () => {
  it('lee categoría, cuota y débito', () => {
    expect(leerMonotributo('Categoría E\nCuota mensual $ 173.661,45\nNo estás adherido al débito automático')).toEqual({ categoria_vigente: 'E', cuota_mensual: 173661.45, debito_automatico: 'NO' });
    expect(leerMonotributo('CATEGORÍA ACTUAL: C  Débito automático: SÍ')).toEqual({ categoria_vigente: 'C', cuota_mensual: null, debito_automatico: 'SI' });
    const portal = 'Categoría E LOCACIONES DE SERVICIOS Tu próximo vencimiento es el 21-dic-2026 y el importe a pagar es $173.661,45. Débito Automático Podés pagar el Monotributo mediante débito automático informándonos tu cuenta bancaria. Adherirme Factura Electrónica Medios de Pago adherirte al débito automático o abonar';
    expect(leerMonotributo(portal)).toEqual({ categoria_vigente: 'E', cuota_mensual: 173661.45, debito_automatico: 'NO' });
    expect(leerMonotributo('Categoría A Medios de Pago').debito_automatico).toBe('NO');
    expect(leerMonotributo('Categoría A Débito Automático Algo nuevo Factura Electrónica').debito_automatico).toBeNull();
    expect(leerMonotributo('la categoría a la que pertenece. Categoría A Categoría B')).toEqual({ categoria_vigente: null, cuota_mensual: null, debito_automatico: null });
  });
});

describe('categoría', () => {
  it('el encabezado manda sobre otras menciones', () => {
    expect(leerMonotributo('Categoría E LOCACIONES DE SERVICIOS Tope categoría E Tope categoría F').categoria_vigente).toBe('E');
    expect(leerMonotributo('J VENTA DE COSAS MUEBLES').categoria_vigente).toBe('J');
  });
  it('sale del JSON, si no es la lista de categorías', () => {
    expect(categoriaDeJson({ d: '{"datos":{"codigoCategoria":"E","otra":"F"}}' })).toBe('E');
    expect(categoriaDeJson({ descCategoria: 'Categoría J VENTA DE COSAS MUEBLES' })).toBe('J');
    expect(categoriaDeJson([{ categoria: 'A' }, { categoria: 'B' }])).toBeNull();
    expect(categoriaDeJson(null)).toBeNull();
  });
  it('se deduce por lo que paga, con los casos reales', () => {
    const c = (letra: string, impuestoServicios: number, impuestoBienes: number, aportes: number) => ({ letra, impuestoServicios, impuestoBienes, totalServicios: impuestoServicios + aportes, totalBienes: impuestoBienes + aportes }) as CategoriaArca;
    const T = [c('D', 29790.79, 27742.67, 54822.14), c('E', 55857.73, 44313.79, 63953.72), c('I', 814591.79, 325836.71, 149156.07), c('J', 977510.14, 391004.07, 189789.62)];
    // D y E pagan además Ingresos Brutos; J, solo el impuesto.
    expect([categoriaPorCuota(29790.79, 125297.93, T), categoriaPorCuota(55857.73, 173661.45, T), categoriaPorCuota(null, 963747.86, T), categoriaPorCuota(null, 391004.07, T)]).toEqual(['D', 'E', 'I', 'J']);
    expect([actividadDe('Categoría E LOCACIONES DE SERVICIOS', 'E', null, T), actividadDe('J VENTA DE COSAS MUEBLES', 'J', null, [])]).toEqual(['Servicios', 'Venta de cosas muebles']);
    expect([actividadDe('', 'J', 391004.07, T), actividadDe('', 'E', 55857.73, T), actividadDe('', 'E', 1, T), actividadDe('', null, 55857.73, T)]).toEqual(['Venta de cosas muebles', 'Servicios', null, null]);
    expect([categoriaPorCuota(null, 173661.45, T), categoriaPorCuota(null, null, T), categoriaPorCuota(5, 5, [])]).toEqual([null, null, null]);
  });
});

describe('tarjeta de pagos', () => {
  const p = { ...pagosVacios('ok'), actualizada_en: '2026-12-16T18:04:00Z' };
  const debe = (periodo: string, capital = 100, concepto = 'Impuesto Integrado (020)', intereses = 15) => ({ periodo, concepto, capital, intereses, total: capital + intereses });
  const con = (items: ReturnType<typeof debe>[], x = {}) => ({ ...p, cuota_mensual: 100, composicion_deuda: items, periodos_adeudados: contarPeriodos(items), pendiente_pago: 1, ...x });
  it('para la baja cuenta solo la racha actual con capital del Monotributo', () => {
    const b = (...items: ReturnType<typeof debe>[]) => periodosBaja(con(items));
    expect([b(), b(debe('11/2026')), b(debe('11/2026'), debe('10/2026'), debe('08/2026'))]).toEqual([0, 1, 2]);
    // Intereses sueltos, diferencias chicas y Autónomos no cuentan, y cortan la racha.
    expect([b(debe('11/2026', 0)), b(debe('11/2026', 20)), b(debe('11/2026', 100, 'Autonomo. (AUT)')), b(debe('11/2026'), debe('10/2026', 0), debe('09/2026'))]).toEqual([0, 0, 0, 1]);
    // Una racha que terminó hace tiempo tampoco; una que cruza de año, sí.
    expect(b(debe('12/2024'), debe('11/2024'))).toBe(0);
    expect(periodosBaja(con([debe('01/2027'), debe('12/2026')], { actualizada_en: '2027-02-10T15:00:00Z' }))).toBe(2);
    // El mes de la lectura, recién cuando venció; y si ese se pagó, la racha se cortó.
    expect(periodosBaja(con([debe('12/2026'), debe('11/2026')], { periodos_adeudados: 1 }))).toBe(1);
    expect(periodosBaja(con([debe('12/2026'), debe('11/2026')], { actualizada_en: '2026-12-28T15:00:00Z' }))).toBe(2);
    expect(periodosBaja(con([debe('11/2026')], { actualizada_en: '2026-12-28T15:00:00Z' }))).toBe(0);
  });
  it('dice qué meses cuenta y de qué se compone la cuota de cada cliente', () => {
    expect(mesesBaja(con([debe('11/2026'), debe('10/2026'), debe('08/2026')]))).toEqual(['11/2026', '10/2026']);
    const propio = [{ concepto: 'Impuesto Integrado (020)', importe: 100 }];
    expect(detalleCuota(con([], { cuota_detalle: propio }))).toEqual(propio);
    // Sin el detalle, sale del último mes que se debe entero, sin Autónomos; si no da la cuota, no se muestra.
    expect(detalleCuota(con([debe('11/2026', 20), debe('10/2026', 60), debe('10/2026', 40, 'Jubilación (021)'), debe('10/2026', 9, 'Autonomo. (AUT)')]))).toEqual([{ concepto: 'Impuesto Integrado (020)', importe: 60 }, { concepto: 'Jubilación (021)', importe: 40 }]);
    expect(detalleCuota(con([debe('11/2026', 20)], { cuota_detalle: [{ concepto: 'x', importe: 7 }] }))).toEqual([]);
  });
  it('texto y color del aviso, barra y fecha', () => {
    const a = (soloAnio: boolean, ...items: ReturnType<typeof debe>[]) => Object.values(avisoPagos(con(items), soloAnio, 2026)).join('|');
    expect([a(false), a(false, debe('11/2026')), a(false, debe('11/2026'), debe('10/2026'))]).toEqual(['Al día|ok', '1 período adeudado|ambar', '2 períodos adeudados consecutivos|mal']);
    // Con deuda nunca dice «Al día» a secas; la foto del mail mira solo el año.
    expect([a(false, debe('06/2026', 0)), a(true, debe('06/2026', 0)), a(false, debe('12/2024')), a(true, debe('12/2024'))]).toEqual(['Cuotas al día · otros saldos|ambar', 'Cuotas al día · otros saldos|ambar', 'Deuda de años anteriores|ambar', '2026 al día|ok']);
    expect(avancePagos(con([debe('11/2026'), debe('10/2026')]))).toBe(20);
    expect(fechaPagos(p.actualizada_en)).toBe('16 dic, 15:04');
  });
  it('separa la deuda del año en curso de la anterior', () => {
    const c = (periodos_adeudados: number, ...periodos: string[]) => ({ ...p, periodos_adeudados, composicion_deuda: periodos.map((x) => ({ ...item(x), capital: 10, total: 10 })) });
    const d = c(4, '12/2026', '11/2026', '11/2026', '03/2025', '12/2024', '11/2024');
    expect(deudaPorAnio(d).map((a) => [a.anio, a.total, a.periodos, a.sin_vencer, a.meses.length])).toEqual([[2026, 30, 1, 1, 2], [2025, 10, 1, 0, 1], [2024, 20, 2, 0, 2]]);
    expect(desgloseDeuda(d, 2026)).toEqual({ actual: { detalle: '2026 · 1 período + 1 sin vencer', total: 30 }, anteriores: { detalle: '2024–2025 · 3 períodos', total: 30, conceptos: [{ nombre: 'Cuotas de Monotributo', total: 30 }] } });
    expect(desgloseDeuda(c(0, '12/2026'), 2026)).toEqual({ actual: { detalle: '2026 · 1 sin vencer', total: 10 }, anteriores: null });
    expect(desgloseDeuda(c(1, '05/2024'), 2026)).toEqual({ actual: { detalle: '2026 · 0 períodos', total: 0 }, anteriores: { detalle: '2024 · 1 período', total: 10, conceptos: [{ nombre: 'Cuotas de Monotributo', total: 10 }] } });
    expect(desgloseDeuda(p, 2026)).toEqual({ actual: { detalle: '2026 · 0 períodos', total: 0 }, anteriores: null });
  });
  it('separa las cuotas de lo demás, y los saldos ínfimos no son períodos', () => {
    // El caso real: en el Portal figura al día y en CCMA debe Autónomos, intereses y un centavo.
    const AUT = 'Autonomo. (AUT)';
    const d = con([debe('06/2026', 0, AUT, 240.52), debe('02/2026', 0, undefined, 33.3), debe('12/2024', 163025.52, AUT, 31527.51), debe('08/2024', 0, AUT, 0.01)]);
    const t = tiposDeuda(mesesDeuda(d));
    expect(desgloseDeuda(d, 2026).anteriores!.conceptos.map((c) => [c.nombre, c.total.toFixed(2)])).toEqual([['Autónomos, con intereses', '194553.04']]);
    expect([t.cuotas, t.autonomos, t.intereses, t.sin_vencer].map((x) => x.toFixed(2))).toEqual(['0.00', '194793.56', '33.30', '0.00']);
    expect([periodosAdeudados(d), periodosBaja(d), avisoPagos(d, false, 2026).texto]).toEqual([3, 0, 'Cuotas al día · otros saldos']);
    expect(mesesDeuda(d).map((m) => m.residual)).toEqual([false, false, false, true]);
    expect(partesDeuda(mesesDeuda(d)[2]).filter((x) => x.debe).map((x) => x.nombre)).toEqual(['Autónomos', 'Intereses']);
    expect(avisoPagos(con([debe('08/2024', 0, AUT, 0.01)]), false, 2026)).toEqual({ texto: 'Al día', tono: 'ok' });
    // La cuota que no venció no es impaga.
    expect(tiposDeuda(mesesDeuda(con([debe('12/2026')], { periodos_adeudados: 0 })))).toMatchObject({ cuotas: 0, sin_vencer: 115 });
  });
  it('el mail lleva solo la deuda del año en curso', () => {
    const mail = (...items: ReturnType<typeof debe>[]) => tablaDeuda({ pagos_arca: con(items) } as MetricasCliente, 2026);
    const t = mail(debe('11/2026'), debe('06/2026'), debe('12/2025'), debe('11/2024'));
    expect(t).toContain('deuda del año 2026 de <strong>$ 230,00</strong>');
    expect(t.match(/Mes \d{2}\/\d{4}/g)).toEqual(['Mes 11/2026', 'Mes 06/2026']);
    expect([mail(debe('12/2025')), mail()]).toEqual(['', '']);
  });
  it('una lectura fallida conserva la anterior', () => {
    expect(hayPagos(pagosVacios('error'))).toBe(false);
    const r = unirPagos({ ...p, pendiente_pago: 5 }, pagosVacios('error', 'falló'));
    expect(r).toMatchObject({ estado: 'error', mensaje_estado: 'falló', pendiente_pago: 5, actualizada_en: p.actualizada_en });
    expect(unirPagos(r, p)).toEqual(p);
  });
});
