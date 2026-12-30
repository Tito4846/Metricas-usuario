import type { AjusteIpc } from './models';

/** El tope publicado, llevado a la próxima recategorización con la inflación del semestre. */
export const topeProyectado = (tope: number, ipc: Pick<AjusteIpc, 'factor_compuesto'>): number => Math.round(tope * ipc.factor_compuesto * 100) / 100;
