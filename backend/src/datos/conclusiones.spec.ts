import { describe, expect, it } from 'vitest';
import { evaluar } from '../arca/fiscal';
import { cambioCuota, conclusiones, cuotaEn, margenHastaCierre, pendientesDe, simular } from '@shared/conclusiones';
import { prioridadDe } from '@shared/prioridad';
import { estadoRecategorizacion, filaRecategorizacion, periodoRecategorizacion } from '@shared/recategorizacion';
import type { CategoriaArca, DatosPagosArca, MetricasCliente } from '@shared/models';

const fila = (letra: string, ingresosBrutos: number, imp: number, sipa: number, obraSocial: number) =>
  ({ letra, ingresosBrutos, impuestoServicios: imp * 2, impuestoBienes: imp, sipa, obraSocial }) as CategoriaArca;
const TABLA = [fila('A', 120, 1, 10, 20), fila('B', 240, 2, 11, 20), fila('C', 360, 4, 12, 20), fila('D', 480, 8, 13, 30)];
const TOPES = Object.fromEntries(TABLA.map((c) => [c.letra, c.ingresosBrutos]));

/** `meses`: lo facturado en los 12 meses que terminan en el de hoy. */
function cliente(categoria: string | null, meses: number[], hoy: Date, x: Partial<MetricasCliente> = {}): MetricasCliente {
  const mensual = meses.map((ingresos, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - 11 + i, 1);
    return { mes: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, etiqueta: '', ingresos, gastos: 0 };
  });
  const total = meses.reduce((a, b) => a + b, 0);
  const series = { mensual } as MetricasCliente['series'];
  return { categoria, series, facturado_12m: total, facturado_ultimo_mes: meses[11], ultima_actualizacion: hoy.toISOString(), ...evaluar(total, series, categoria, TOPES, hoy), ...x } as MetricasCliente;
}
const parejo = (n: number) => Array<number>(12).fill(n);
const DIC = new Date(2026, 11, 28);
const MAR = new Date(2026, 2, 15);
const pagos = (detalle: [string, number][], x: Partial<DatosPagosArca> = {}) =>
  ({ actualizada_en: '2026-12-28T12:00:00Z', cuota_mensual: detalle.reduce((a, d) => a + d[1], 0), cuota_detalle: detalle.map(([concepto, importe]) => ({ concepto, importe })), composicion_deuda: [], periodos_adeudados: 0, pendiente_pago: 0, debito_automatico: 'NO', ...x }) as DatosPagosArca;

describe('conclusiones', () => {
  const titulos = (m: MetricasCliente, hoy = DIC) => conclusiones(m, hoy).map((c) => [c.tono, c.titulo]);
  it('dice a qué categoría pasa, por cuánto y cuándo', () => {
    const [c] = conclusiones(cliente('B', parejo(25), DIC), DIC);
    expect(c).toMatchObject({ tono: 'mal', titulo: 'Te corresponde pasar de la B a la C' });
    expect(c.detalle.replace(/\s/g, ' ')).toBe('Se pasó por $ 60 del tope de la B. El semestre cierra el 31/12 (faltan 3 días) y la recategorización se hace en enero.');
    expect(conclusiones(cliente('B', parejo(25), new Date(2027, 0, 10)), new Date(2027, 0, 10))[0].detalle).toMatch(/Este mes se hace la recategorización.*31\/12/);
  });
  it('distingue excluido, bajar, sin categoría y nada urgente', () => {
    expect(titulos(cliente('D', parejo(50), DIC))[0]).toEqual(['mal', 'Superaste el tope máximo del Monotributo']);
    expect(titulos(cliente('D', parejo(15), DIC))).toEqual([['info', 'Por lo facturado te alcanza la B']]);
    expect(titulos(cliente('B', parejo(19), DIC))).toEqual([['ambar', 'Estás cerca del tope de la B']]);
    expect(titulos(cliente(null, parejo(15), DIC))[0][1]).toMatch(/Falta su categoría.*la B/);
    expect(titulos(cliente('B', parejo(15), DIC))).toEqual([['ok', 'Nada urgente']]);
    expect(conclusiones({ ...cliente('B', parejo(0), DIC), facturado_12m: null, facturado_ultimo_mes: null }, DIC)).toEqual([]);
  });
  it('marca un mes fuera de lo común, pero no a quien recién empieza', () => {
    const salto = [...Array<number>(11).fill(10), 60];
    expect(titulos(cliente('B', salto, DIC))).toEqual([['ambar', 'Facturaste mucho más que lo habitual']]);
    expect(titulos(cliente('B', [...Array<number>(10).fill(0), 60, 100], DIC)).some((t) => /habitual/.test(t[1]))).toBe(false);
  });
  it('la deuda seguida es grave y va primero', () => {
    const debe = (ps: string[]) => pagos([['Impuesto Integrado (020)', 100]], { periodos_adeudados: ps.length, pendiente_pago: 100 * ps.length, composicion_deuda: ps.map((periodo) => ({ periodo, concepto: 'Impuesto Integrado (020)', capital: 100, intereses: 0, total: 100 })) });
    const m = cliente('D', parejo(15), DIC);
    expect(titulos({ ...m, pagos_arca: debe(['12/2026', '11/2026']) })).toEqual([['mal', 'Debe 2 períodos'], ['info', 'Por lo facturado te alcanza la B']]);
    expect(titulos({ ...m, pagos_arca: debe(['08/2026', '03/2026']) })[0]).toEqual(['ambar', 'Debe 2 períodos']);
  });
});

describe('cuota de la categoría nueva', () => {
  const bienes = { actividad: 'Venta de cosas muebles' };
  const m = cliente('B', parejo(25), DIC);
  it('usa solo lo que paga y deja aparte Ingresos Brutos', () => {
    const completo = pagos([['Impuesto Integrado (020)', 2], ['Jubilación (021)', 11], ['Obra Social (024)', 20], ['Ingresos Brutos Buenos Aires (5095)', 9]]);
    expect(cambioCuota({ ...m, pagos_arca: completo }, bienes, TABLA)).toMatchObject({ motivo: 'corresponde', desde: { letra: 'B', importe: 33 }, hasta: { letra: 'C', importe: 36 }, diferencia: 3, provincial: 9, segunCliente: true, distinta: false });
    expect(cambioCuota({ ...m, pagos_arca: pagos([['Impuesto Integrado (020)', 2]]) }, bienes, TABLA)).toMatchObject({ desde: { importe: 2 }, hasta: { importe: 4 }, conceptos: ['Impuesto Integrado'] });
  });
  it('cuenta a las personas de la obra social y avisa si la tabla ya no coincide', () => {
    const familia = pagos([['Impuesto Integrado (020)', 2], ['Jubilación (021)', 11], ['Obra Social (024)', 60]]);
    expect(cambioCuota({ ...cliente('B', parejo(35), DIC), pagos_arca: familia }, bienes, TABLA)).toMatchObject({ hasta: { letra: 'D', importe: 8 + 13 + 90 }, distinta: false });
    expect(cambioCuota({ ...m, pagos_arca: pagos([['Impuesto Integrado (020)', 1]]) }, bienes, TABLA)?.distinta).toBe(true);
  });
  it('sin detalle usa la tabla, y sin actividad no inventa', () => {
    expect(cambioCuota(m, { actividad: 'Servicios' }, TABLA)).toMatchObject({ desde: { importe: 35 }, hasta: { importe: 40 }, segunCliente: false });
    expect(cambioCuota(m, {}, TABLA)).toBeNull();
    expect(cambioCuota(cliente('D', parejo(50), DIC), bienes, TABLA)).toBeNull();
    expect(cambioCuota(cliente('B', parejo(15), DIC), bienes, TABLA)).toMatchObject({ motivo: 'igual', diferencia: 0 });
  });
});

describe('cuánto puede facturar hasta el cierre', () => {
  it('descuenta los meses que ya no cuentan al cierre y lo reparte', () => {
    // Al 30/06 cuentan de julio a junio: los tres primeros (abr, may, jun) quedan afuera.
    const r = margenHastaCierre(cliente('B', parejo(15), MAR), TABLA)!;
    expect(r).toMatchObject({ letra: 'B', pasada: false, total: 240 - 9 * 15, cierre: '2026-06-30', dias: 107 });
    expect(r.porMes).toBe(Math.floor(105 / (108 / 30.4)));
  });
  it('si ya se pasó, mide contra la que le corresponde; con pocos días da solo el total', () => {
    expect(margenHastaCierre(cliente('B', parejo(25), DIC), TABLA)).toMatchObject({ letra: 'C', pasada: true, total: 60, porMes: null });
    expect(margenHastaCierre(cliente('D', parejo(50), DIC), TABLA)).toBeNull();
  });
});

describe('simulador', () => {
  const bienes = { actividad: 'Venta de cosas muebles' };
  const con = (categoria: string | null, porMes: number, monto: number, hoy = DIC, habitual = false) => simular(cliente(categoria, parejo(porMes), hoy), bienes, TABLA, monto, habitual);
  it('dice si sube, cuánto queda y cuánto pagaría', () => {
    expect(con('B', 15, 40)).toMatchObject({ total: 220, con: 'B', sube: false, queda: 20, cuota: { diferencia: 0 } });
    expect(con('B', 15, 100)).toMatchObject({ con: 'C', sube: true, queda: 80, cuota: { hoy: 33, nueva: 36, diferencia: 3 } });
    expect(con('D', 15, 100)).toMatchObject({ con: 'C', sube: false, queda: 200 });
  });
  it('distingue al que ya se pasó, al que queda afuera y al que no tiene categoría', () => {
    expect(con('B', 25, 10)).toMatchObject({ sin: 'C', con: 'C', sube: false, queda: 50 });
    expect(con('D', 15, 400)).toMatchObject({ con: 'EXCEDE_K', sube: true, queda: null, cuota: null });
    expect(con(null, 15, 100)).toMatchObject({ actual: 'B', con: 'C', sube: true, cuota: null });
    expect(con('B', 15, 0)).toBeNull();
  });
  it('avisa la exclusión por los últimos 365 días aunque al cierre entre', () => {
    // En julio, al cierre de diciembre ya salieron los meses de agosto a diciembre del año anterior.
    const JUL = new Date(2026, 6, 20);
    expect(con('D', 39, 50, JUL)).toMatchObject({ con: 'C', excluido: 'factura', queda: null, cuota: null });
    expect(con('D', 39, 12, JUL)).toMatchObject({ excluido: null });
    expect(con('D', 41, 1, JUL)).toMatchObject({ con: 'C', excluido: 'ya', queda: null });
    const m = { ...cliente('D', parejo(15), DIC), facturado_365d: 470 };
    expect(simular(m, bienes, TABLA, 11, false)).toMatchObject({ excluido: 'factura' });
  });
  it('puede sumar lo que suele facturar hasta el cierre', () => {
    expect(con('B', 15, 40, MAR, true)).toMatchObject({ habitual: 53, total: 9 * 15 + 53 + 40, con: 'B' });
    expect(con('B', 15, 40, MAR)).toMatchObject({ habitual: 0, total: 175 });
    expect(con('B', 15, 40, DIC, true)).toMatchObject({ habitual: 0 });
  });
});

describe('recategorización', () => {
  const ENE = new Date(2027, 0, 12);
  const VACIO = { estado: null, movimientos: [] };
  it('sabe qué cierre se trabaja y cuándo se presenta', () => {
    const p = (a: number, m: number, d: number) => Object.values(periodoRecategorizacion(new Date(a, m, d)));
    expect(p(2026, 11, 28)).toEqual(['2026-12-31', 'enero de 2027', false]);
    expect(p(2027, 0, 12)).toEqual(['2026-12-31', 'enero de 2027', true]);
    expect(p(2027, 1, 10)).toEqual(['2026-12-31', 'enero de 2027', true]);
    expect(p(2027, 1, 11)).toEqual(['2027-06-30', 'julio de 2027', false]);
    expect(p(2027, 6, 1)).toEqual(['2027-06-30', 'julio de 2027', true]);
    expect(p(2027, 8, 1)).toEqual(['2027-12-31', 'enero de 2028', false]);
  });
  it('en enero usa los 12 meses cerrados, no los que llegan a hoy', () => {
    const p = periodoRecategorizacion(ENE);
    // Enero vino muy alto: no cuenta para el cierre de diciembre.
    const m = cliente('B', [...Array<number>(11).fill(15), 200], ENE);
    expect(m.categoria_sugerida).toBe('D');
    expect(filaRecategorizacion(m, TABLA, p)).toMatchObject({ definitivo: false });
    const leido = { ...m, facturado_cierre: { cierre: '2026-12-31', total: 180 } };
    expect(filaRecategorizacion(leido, TABLA, p)).toEqual({ tipo: 'igual', total: 180, letra: 'B', definitivo: true });
    expect(pendientesDe(leido, ENE, TABLA).some((c) => c.tema === 'sube')).toBe(false);
    const pasado = { ...m, facturado_cierre: { cierre: '2026-12-31', total: 300 } };
    expect(pendientesDe(pasado, ENE, TABLA)[0]).toMatchObject({ clave: 'sube:C', titulo: 'Te corresponde pasar de la B a la C' });
    expect(pendientesDe(pasado, ENE, TABLA)[0].detalle.replace(/\s/g, ' ')).toMatch(/31\/12 se pasó por \$ 60/);
  });
  it('ya leído el cierre, estar cerca del tope cuenta para el próximo', () => {
    const m = { ...cliente('B', parejo(19), ENE), facturado_cierre: { cierre: '2026-12-31', total: 200 } };
    expect(pendientesDe(m, ENE, TABLA)[0]).toMatchObject({ clave: 'cerca:B', detalle: expect.stringContaining('próximo cierre') });
  });
  it('una lectura de antes del cierre no es definitiva', () => {
    const m = cliente('B', parejo(15), DIC);
    expect(filaRecategorizacion(m, TABLA, periodoRecategorizacion(ENE))).toMatchObject({ tipo: 'igual', total: 180, definitivo: false });
    expect(filaRecategorizacion(m, TABLA, periodoRecategorizacion(DIC))).toMatchObject({ tipo: 'igual', definitivo: false });
    expect(filaRecategorizacion(cliente('D', parejo(15), DIC), TABLA, periodoRecategorizacion(DIC)).tipo).toBe('baja');
    expect(filaRecategorizacion(cliente('D', parejo(50), DIC), TABLA, periodoRecategorizacion(DIC)).tipo).toBe('excluido');
    expect(filaRecategorizacion(null, TABLA, periodoRecategorizacion(DIC)).tipo).toBe('sin_datos');
  });
  it('el que queda igual no necesita nada, y lo marcado a mano manda', () => {
    const a = conRecategorizacion({}, '1', '2026-12-31', 'hecha', ENE);
    expect(estadoRecategorizacion(a['1'], '2026-12-31', { tipo: 'sube', definitivo: true })).toEqual({ estado: 'hecha', solo: false });
    expect(estadoRecategorizacion(a['1'], '2027-06-30', { tipo: 'sube', definitivo: true }).estado).toBeNull();
    expect(estadoRecategorizacion(VACIO, '2026-12-31', { tipo: 'igual', definitivo: true })).toEqual({ estado: 'no_hace_falta', solo: true });
    expect(estadoRecategorizacion(VACIO, '2026-12-31', { tipo: 'igual', definitivo: false }).estado).toBeNull();
    expect(conRecategorizacion(a, '1', '2026-12-31', null)['1'].recategorizaciones).toEqual({});
    expect(() => conRecategorizacion({}, '1', '2026-11-30', 'hecha')).toThrow(/cierre/);
    expect(() => conRecategorizacion({}, '1', '2026-12-31', 'x')).toThrow(/no existe/);
    // Cambiar el estado del seguimiento no borra la recategorización.
    expect(conEstado(a, '1', 'avisado')['1'].recategorizaciones?.['2026-12-31'].estado).toBe('hecha');
  });
  it('lo resuelto guarda qué había pendiente', () => {
    const a = conEstado({}, '1', 'resuelto', DIC, ['debe:2']);
    expect(a['1'].resuelto_por).toEqual(['debe:2']);
    expect(conEstado(a, '1', 'resuelto', DIC, ['debe:2'])).toBe(a);
    expect(conEstado(a, '1', 'resuelto', DIC, ['debe:3'])['1'].resuelto_por).toEqual(['debe:3']);
    expect(conEstado(a, '1', null)['1'].resuelto_por).toBeUndefined();
  });
  it('la cuota de otra categoría y la exclusión por 365 días', () => {
    const m = cliente('B', parejo(15), DIC);
    expect(cuotaEn(m, { actividad: 'Venta de cosas muebles' }, TABLA, 'C')).toEqual({ nueva: 36, diferencia: 3 });
    expect(cuotaEn(m, null, TABLA, 'C')).toBeNull();
    expect(conclusiones({ ...m, facturado_365d: 500 }, DIC, TABLA)[0].tema).toBe('excluido');
  });
});

describe('lo que se ve venir', () => {
  const claves = (m: MetricasCliente, hoy = DIC, actividad?: string) => conclusiones(m, hoy, TABLA, actividad).map((c) => c.clave);
  const conGastos = (m: MetricasCliente, actividad: number, otros = 0): MetricasCliente =>
    ({ ...m, series: { ...m.series!, con_gastos: true, mensual: m.series!.mensual.map((x) => ({ ...x, gastos: actividad + otros, gastos_actividad: actividad })) } });

  it('con el cierre encima, avisa a qué categoría apunta en el que sigue y cuánto facturar para no pasar', () => {
    // Hoy suma 160 (B). A 25 por mes, a junio cuentan jul-dic (130 con diciembre) más 6 meses de 25.
    const m = cliente('B', [5, 5, 5, 5, 5, 5, 5, 25, 25, 25, 25, 25], DIC);
    const c = conclusiones(m, DIC, TABLA).find((x) => x.tema === 'previo')!;
    expect(c).toMatchObject({ clave: 'previo:C', tono: 'info', titulo: 'Para el cierre de junio apunta a la C' });
    expect(c.detalle.replace(/\s/g, ' ')).toBe('Con lo que venís facturando ($ 25 por mes) sumarías $ 280. Para quedarte en la B, hasta $ 18 por mes.');
    expect(claves(cliente('B', parejo(15), DIC))).toEqual(['ok']);
  });
  it('dice en qué mes queda excluido si sigue así, y no lo repite si ya está excluido', () => {
    const m = cliente('D', [10, 10, 10, 10, 10, 10, 10, 60, 60, 60, 60, 60], DIC);
    expect(conclusiones(m, DIC, TABLA).find((c) => c.clave === 'exclusion')).toMatchObject({ titulo: 'A este ritmo quedás fuera del Monotributo en marzo', fecha: '2027-03-01' });
    expect(claves(cliente('D', parejo(50), DIC))).not.toContain('exclusion');
    // Hoy le alcanzaría una más baja, pero no se contradice.
    expect(claves(cliente('D', [0, 0, 0, 0, 0, 0, 0, 0, 90, 90, 90, 80], DIC))).not.toContain('baja');
  });
  it('las compras de la actividad excluyen al 80 % del máximo en bienes y al 40 % en servicios', () => {
    // El máximo es 480: 384 en bienes, 192 en servicios.
    const m = conGastos(cliente('B', parejo(15), DIC), 16);
    expect(claves(m, DIC, 'Servicios')).toEqual(['compras:limite']);
    expect(claves(conGastos(m, 13), DIC, 'Servicios')).toEqual(['compras:cerca']);
    expect(claves(m, DIC, 'Venta de cosas muebles')).toEqual(['compras:mas']);
    expect(claves(conGastos(m, 5, 5), DIC, 'Servicios')).toEqual(['ok']);
  });
  it('avisa si dejó de facturar y si tiene plata a favor', () => {
    expect(claves(cliente('B', [...Array<number>(9).fill(15), 0, 0, 0], DIC))).toContain('quieto');
    expect(claves(cliente('B', [...Array<number>(10).fill(15), 0, 0], DIC))).not.toContain('quieto');
    expect(claves({ ...cliente('B', parejo(15), DIC), pagos_arca: pagos([['Impuesto Integrado (020)', 100]], { saldo_a_favor: 60 }) })).toEqual(['favor']);
  });
});

describe('prioridad', () => {
  const nivel = (m: MetricasCliente | null, hoy = DIC) => prioridadDe(m, hoy, TABLA).nivel;
  it('subir de categoría es urgente solo con el cierre encima', () => {
    expect(nivel(cliente('B', parejo(25), DIC))).toBe('urgente');
    expect(nivel(cliente('B', parejo(25), MAR), MAR)).toBe('pronto');
    expect(nivel(cliente('D', parejo(50), MAR), MAR)).toBe('urgente');
  });
  it('separa lo que hay que resolver de lo que hay que seguir', () => {
    expect(nivel(cliente('B', parejo(19), DIC))).toBe('pronto');
    expect(nivel(cliente('D', parejo(15), DIC))).toBe('seguir');
    expect(nivel(cliente('B', parejo(15), DIC))).toBe('al_dia');
  });
  it('una lectura vieja no puede decir que está al día', () => {
    const vieja = { ultima_actualizacion: '2026-10-01T12:00:00Z' };
    expect(nivel(null)).toBe('sin_datos');
    expect(nivel(cliente('B', parejo(15), DIC, vieja))).toBe('sin_datos');
    expect(nivel(cliente('B', parejo(25), DIC, vieja))).toBe('urgente');
  });
});
