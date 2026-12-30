import { describe, expect, it } from 'vitest';
import { leerReferencias, leerTablaArca } from './categorias-arca';

const celda = (id: string, v: string) => `<td headers="th_A_t15 ${id}_t15" data-title="x">${v} </td>`;
const pagina = (ingresos = '$12.009.410,45') => `
<h3><span>Valores de aplicación desde el 1/08/2026</span></h3>
<table><thead><tr><th id="th_ing_br_t15">Ingresos brutos</th></tr></thead><tbody><tr>
<th id="th_A_t15" scope="row" headers="th_cat_t14">A</th>
${celda('th_ing_br', ingresos)}
<!-- ${celda('th_act', 'No excluida')} -->
${celda('th_sup_af', 'Hasta 30 m&#178;')}${celda('th_energ', 'Hasta 3330 kWh')}${celda('th_alq', '$2.792.886,15')}
${celda('th_venta_cosas_muebles', '$716.840,77')}${celda('th_imp_int_t15 th_imp_int_loc', '$5.585,77')}${celda('th_imp_int_t15 th_imp_int_ven', '$5.585,77')}
${celda('th_ap_sipa', '$18.246,86')}${celda('th_ap_obra_soc', '$25.694,55')}${celda('th_total_t15 th_total_loc', '$49.527,18')}${celda('th_total_t15 th_total_ven', '$49.527,18')}
</tr></tbody></table>`;

describe('leerReferencias', () => {
  it('lee párrafos, listas y enlaces de ARCA', () => {
    const html = `<div class="referencias"><p class="small">(*) No ingresarán:</p><ul><li>Los  promovidos.</li><li>Otros.</li></ul>
      <p>(**) Salvo las <a href="https://biblioteca.afip.gob.ar/x?p=t:RAG|n:1" target="_blank">que determine  ARCA</a>.</p><p>Ver <a href="javascript:alert(1)">esto</a></p></div><p>fuera</p>`;
    const r = leerReferencias(html);
    expect(r).toHaveLength(3);
    expect(r[0]).toEqual({ partes: [{ texto: '(*) No ingresarán:' }], items: ['Los promovidos.', 'Otros.'] });
    expect(r[1].partes).toEqual([{ texto: '(**) Salvo las ' }, { texto: 'que determine ARCA', enlace: expect.stringContaining('https://biblioteca.afip.gob.ar/x') }, { texto: '.' }]);
    expect(r[2].partes[1]).toEqual({ texto: 'esto' });
    expect(leerReferencias('<html></html>')).toEqual([]);
  });
});

describe('leerTablaArca', () => {
  it('lee la vigencia y los valores', () => {
    expect(leerTablaArca(pagina())).toEqual({
      vigenteDesde: '1/08/2026',
      categorias: [{
        letra: 'A', ingresosBrutos: 12009410.45, superficie: 'Hasta 30 m²', energia: 'Hasta 3330 kWh', alquileres: 2792886.15, precioUnitario: 716840.77,
        impuestoServicios: 5585.77, impuestoBienes: 5585.77, sipa: 18246.86, obraSocial: 25694.55, totalServicios: 49527.18, totalBienes: 49527.18,
      }],
    });
  });

  it('falla en vez de mostrar valores dudosos si la página cambió', () => {
    expect(() => leerTablaArca('<html></html>')).toThrow(/no se encontró la tabla/);
    expect(() => leerTablaArca(pagina('a confirmar'))).toThrow(/no se entiende un importe/);
    expect(() => leerTablaArca(pagina(''))).toThrow(/falta un dato/);
  });
});
