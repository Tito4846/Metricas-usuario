import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Perfil, PeriodosLeidos } from '@shared/gestor';
import type { AjusteIpc, CategoriaArca, MetricasCliente } from '@shared/models';

/** Lo que queda en el celular de cada cuenta, si la persona dio permiso. */
export interface Guardado {
  perfil: Perfil;
  /** null: ARCA la rechazó y hay que volver a ingresarla. */
  clave: string | null;
  metricas: MetricasCliente;
  ipc: AjusteIpc | null;
  tabla: CategoriaArca[];
  periodos: PeriodosLeidos;
}

interface CofrePlugin {
  guardar(o: { valor: string }): Promise<void>;
  leer(): Promise<{ valor: string | null }>;
  borrar(): Promise<void>;
}

/** Las versiones anteriores guardaban una sola cuenta, sin lista. */
export function comoCuentas(valor: string | null): Guardado[] {
  if (!valor) return [];
  const v = JSON.parse(valor) as Guardado | { cuentas: Guardado[] };
  return 'cuentas' in v ? v.cuentas : [v];
}

/** Cifrado con el Keystore de Android (android/…/Cofre.java). */
const plugin = registerPlugin<CofrePlugin>('Cofre');

export const cofre = {
  /** El navegador no tiene dónde guardar una clave de forma segura: ahí no se guarda nada. */
  disponible: Capacitor.isNativePlatform(),
  /** La que se usó última va primera. */
  async leer(): Promise<Guardado[]> {
    return cofre.disponible ? comoCuentas((await plugin.leer()).valor) : [];
  },
  guardar: (cuentas: Guardado[]) => plugin.guardar({ valor: JSON.stringify({ cuentas }) }),
  borrar: async () => {
    if (cofre.disponible) await plugin.borrar();
  },
};
