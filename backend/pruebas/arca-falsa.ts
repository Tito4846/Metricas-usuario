import express from 'express';
import type { AddressInfo } from 'node:net';

/**
 * Un ARCA de mentira, con las mismas pantallas que recorre el bot y datos inventados.
 * Sirve para probar todo el camino sin usar la clave de nadie.
 */

export const CUIT = '20111111112';
export const CLAVE = 'clave-de-prueba';
const CON_GUIONES = '20-11111111-2';

const pagina = (cuerpo: string) => `<!doctype html><html lang="es"><meta charset="utf-8"><body>${cuerpo}</body></html>`;
const dd = (d: Date) => d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fecha = (t: string) => {
  const [d, m, a] = t.split('/').map(Number);
  return new Date(a, m - 1, d);
};

/** Una factura por mes y algunas compras, hacia atrás desde hoy. */
function comprobantes(cuales: string, desde: Date, hasta: Date) {
  const hoy = new Date();
  const montos = [900_000, 1_150_000, 980_000, 1_300_000, 1_050_000, 1_420_000];
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, Math.min(5, hoy.getDate()));
    return cuales === 'Emitidos' ? { d, tipo: '11 - Factura C', n: 100 - i, total: montos[i % 6] } : { d, tipo: i % 2 ? '1 - Factura A' : '6 - Factura B', n: 500 - i, total: montos[i % 6] / 4 };
  }).filter((c) => c.d >= desde && c.d <= hasta);
}

function ccma(): string {
  const hoy = new Date();
  const mes = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const periodo = `${String(mes.getMonth() + 1).padStart(2, '0')}/${mes.getFullYear()}`;
  const vence = dd(new Date(mes.getFullYear(), mes.getMonth(), 20));
  const fila = (...c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
  const grupo = (imp: string, nombre: string, monto: string) =>
    fila(periodo, imp, '019', '019', `OBLIGACION MENSUAL ${nombre}`, vence, monto, '', '') + fila(periodo, imp, '', '', 'SALDO', '', '', '', `(${monto})`);
  return `<table><tr>${['Período', 'Impuesto', 'Concepto', 'Subcpto', 'Descripción', 'Fecha Movimiento', 'Debe', 'Haber', 'Saldo'].map((x) => `<th>${x}</th>`).join('')}</tr>
    ${grupo('20', 'IMPUESTO', '10,000.00')}${grupo('21', 'APORTES', '15,000.00')}${grupo('24', 'OBRA SOCIAL', '20,000.00')}</table>
    <p>Total saldo deudor: 45,000.00</p><p>Total saldo acreedor: 0.00</p>`;
}

export async function abrirArcaFalsa(alIngresar = () => {}): Promise<{ login: string; portal: string; vencer: () => void; cerrar: () => void }> {
  const a = express();
  a.use(express.urlencoded({ extended: false }));
  let base = '';
  let abierta = false;
  const login = (paso: 'usuario' | 'clave', msg = '') => pagina(`<form method="post" action="/login"><span id="F1:msg">${msg}</span>
    ${paso === 'usuario' ? '<input id="F1:username" name="usuario"><input type="submit" id="F1:btnSiguiente" value="Siguiente">' : '<input id="F1:password" name="clave" type="password"><input type="submit" id="F1:btnIngresar" value="Ingresar">'}</form>`);
  a.get('/login', (_q, r) => void r.send(login('usuario')));
  a.post('/login', (q, r) => {
    if (q.body.usuario !== undefined) return void r.send(q.body.usuario === CUIT ? login('clave') : login('usuario', 'Número de CUIL/CUIT incorrecto'));
    if (q.body.clave !== CLAVE) return void r.send(login('clave', 'Clave o usuario incorrecto'));
    alIngresar();
    abierta = true;
    r.cookie('sesion', 'abierta');
    r.redirect(`${base.replace('localhost', '127.0.0.1')}/portal`);
  });
  a.get('/portal', (_q, r) => void (!abierta ? r.redirect('/login') : r.send(pagina(`<input id="buscadorInput">
    <a href="/mc" target="_blank">Mis Comprobantes</a> <a href="/mono" target="_blank">Monotributo</a> <a href="/ccma" target="_blank">CCMA - Cuenta corriente de monotributistas</a>
    <a href="#" onclick="document.getElementById('no').hidden=false">Comprobantes en línea</a>
    <div id="no" hidden>Estás por agregar el servicio <button onclick="this.parentNode.hidden=true">Cancelar</button></div>`))));
  a.get('/mono', (_q, r) => void r.send(pagina(`<p>CUIT ${CON_GUIONES}</p><h1>Categoría C LOCACIONES DE SERVICIOS</h1><p>Cuota mensual: $ 45.000,00</p><p>Débito Automático Podés pagar tu cuota mediante débito. Adherirme</p>`)));
  a.get('/ccma', (q, r) => void r.send(pagina(`<p>CUIT ${CON_GUIONES}</p>${q.query['calcular'] ? ccma() : '<form><input type="hidden" name="calcular" value="1"><button>Cálculo de deuda</button></form>'}`)));
  a.get('/mc', (_q, r) => void r.send(pagina(`<h1>Elegí a quién representar</h1><a href="/mc/menu">PRUEBA JUANA ${CON_GUIONES}</a> <a href="/mc/otro">OTRA PERSONA 27-22222222-3</a>`)));
  a.get('/mc/menu', (_q, r) => void r.send(pagina(`<p>${CON_GUIONES}</p><a id="btnEmitidos" href="/mc/lista/Emitidos">Emitidos</a> <a id="btnRecibidos" href="/mc/lista/Recibidos">Recibidos</a>`)));
  a.get('/mc/lista/:cuales', (q, r) => {
    const { cuales } = q.params;
    const rango = String(q.query['fechas'] ?? '');
    const resultado = !rango ? '' : `<a href="/mc/csv/${cuales}?fechas=${encodeURIComponent(rango)}">CSV</a>`;
    r.send(pagina(`<p>${CON_GUIONES}</p><form><input id="fechaEmision" name="fechas" value="${/^[\d/ -]*$/.test(rango) ? rango : ''}"><button id="buscarComprobantes">Buscar</button></form>${resultado}`));
  });
  a.get('/mc/csv/:cuales', (q, r) => {
    const [desde, hasta] = String(q.query['fechas']).split(' - ').map(fecha);
    const filas = comprobantes(q.params.cuales, desde, hasta).map((c) => `"${dd(c.d)}";"${c.tipo}";"1";"${c.n}";"${c.n}";"1";"$";"${c.total.toFixed(2).replace('.', ',')}"`);
    r.attachment(`Mis Comprobantes ${q.params.cuales} - CUIT ${CUIT}.csv`).send(['"Fecha de Emisión";"Tipo de Comprobante";"Punto de Venta";"Número Desde";"Número Hasta";"Tipo Cambio";"Moneda";"Imp. Total"', ...filas].join('\n'));
  });
  const servidor = await new Promise<ReturnType<typeof a.listen>>((ok) => {
    const s = a.listen(0, () => ok(s));
  });
  base = `http://localhost:${(servidor.address() as AddressInfo).port}`;
  return { login: `${base}/login`, portal: `${base.replace('localhost', '127.0.0.1')}/portal`, vencer: () => { abierta = false; }, cerrar: () => { servidor.closeAllConnections(); servidor.close(); } };
}
