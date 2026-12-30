import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Perfil, PeriodosLeidos } from '@shared/gestor';
import type { AjusteIpc, CategoriaArca, MetricasCliente } from '@shared/models';

/** Lo que queda en el celular si la persona dio permiso. */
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

/** Cifrado con el Keystore de Android (android/…/Cofre.java). */
const plugin = registerPlugin<CofrePlugin>('Cofre');

export const cofre = {
  /** El navegador no tiene dónde guardar una clave de forma segura: ahí no se guarda nada. */
  disponible: Capacitor.isNativePlatform(),
  async leer(): Promise<Guardado | null> {
    if (!cofre.disponible) return null;
    const { valor } = await plugin.leer();
    return valor ? (JSON.parse(valor) as Guardado) : null;
  },
  guardar: (g: Guardado) => plugin.guardar({ valor: JSON.stringify(g) }),
  borrar: async () => {
    if (cofre.disponible) await plugin.borrar();
  },
};
