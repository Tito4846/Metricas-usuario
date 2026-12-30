import express, { type NextFunction, type Request, type Response } from 'express';
import { cuitValida, limpiarCuit } from '@shared/cuit';
import type { EstadoGestor, RespuestaMetricas, SolicitudEntrar } from '@shared/gestor';
import { cancelar, estadoLectura, iniciar, leyendo, limpiarLectura } from './arca/lectura';
import { categoriasArca } from './datos/categorias-arca';
import { ajusteIpc } from './datos/ipcIndecService';
import { ponerAlDia } from './datos/metricas';
import { olvidar, perfil, puedeGuardar, sesionActual } from './datos/perfil';
import { chromeInstalado } from './sistema';

const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

const estado = (): EstadoGestor => ({ chrome: chromeInstalado(), puedeGuardar, perfil: perfil(), lectura: estadoLectura() });

const manejar = (f: (req: Request, res: Response) => unknown) => async (req: Request, res: Response) => {
  try {
    await f(req, res);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

export const app = express();

// Solo la app de esta PC: ninguna otra página abierta en el navegador puede usar la API.
app.use((req: Request, res: Response, sigue: NextFunction) => {
  const origen = req.headers.origin;
  if (LOCAL.test(req.headers.host ?? '') && (!origen || LOCAL.test(origen.replace(/^https?:\/\//, '')))) return sigue();
  res.status(403).json({ error: 'Pedido no permitido.' });
});
app.use(express.json({ limit: '10kb' }));

app.get('/api/estado', manejar((_req, res) => res.json(estado())));

app.post('/api/entrar', manejar((req, res) => {
  const { cuit: escrito, clave, guardar } = (req.body ?? {}) as Partial<SolicitudEntrar>;
  const cuit = limpiarCuit(String(escrito ?? ''));
  if (!cuitValida(cuit)) throw new Error('Ese CUIT no es válido: revisá los números.');
  if (typeof clave !== 'string' || !clave) throw new Error('Falta la clave fiscal.');
  if (typeof guardar !== 'boolean') throw new Error('Falta decir si se guardan los datos.');
  if (guardar && !puedeGuardar) throw new Error('Los datos solo se pueden guardar en Windows.');
  const previa = sesionActual();
  if (previa && previa.cuit !== cuit) throw new Error('Ya hay otra persona en la app: primero borrá sus datos.');
  void iniciar({ nombre: '', metricas: null, ...previa, cuit, clave, guardar });
  res.status(202).json(estado());
}));

app.post('/api/actualizar', manejar((_req, res) => {
  const s = sesionActual();
  if (!s) throw new Error('Falta la clave fiscal: ingresá con tu CUIT.');
  void iniciar(s);
  res.status(202).json(estado());
}));

app.post('/api/cancelar', manejar(async (_req, res) => {
  await cancelar();
  res.json(estado());
}));

app.delete('/api/perfil', manejar(async (_req, res) => {
  if (leyendo()) throw new Error('Hay una lectura en curso: esperá a que termine o cancelala.');
  await olvidar();
  limpiarLectura();
  res.json(estado());
}));

app.get('/api/metricas', manejar(async (_req, res) => {
  const s = sesionActual();
  const [escalas, ipc] = await Promise.all([categoriasArca().catch(() => null), ajusteIpc()]);
  const topes = Object.fromEntries((escalas?.categorias ?? []).map((c) => [c.letra, c.ingresosBrutos]));
  res.json({ metricas: s?.metricas ? ponerAlDia(s.metricas, s, topes, ipc) : null, ipc } satisfies RespuestaMetricas);
}));

app.get('/api/categorias-arca', manejar(async (req, res) => res.json(await categoriasArca(req.query['forzar'] === '1'))));

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Esa ruta de la API no existe.' });
});
