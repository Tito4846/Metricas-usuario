import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { cuitValida, limpiarCuit } from '@shared/cuit';
import type { Conocido, PeriodosLeidos, RespuestaEntrar, RespuestaLectura } from '@shared/gestor';
import { leer } from './arca/lectura';
import { MAX_LECTURAS, PRODUCCION, PROXIES } from './config';
import { categoriasArca } from './datos/categorias-arca';
import { abrirSesion, cerrarSesion, leyendoAhora, sesionDe, type Sesion } from './sesiones';

/** Desde donde la app hace los pedidos dentro del celular. */
const APP = 'https://localhost';
const EN_LA_PC = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const HOST_PC = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

class ErrorDePedido extends Error {
  constructor(mensaje: string, readonly estado = 400) {
    super(mensaje);
  }
}

const respuesta = (s: Sesion): RespuestaLectura => ({ lectura: s.lectura, resultado: s.resultado });

/** Lo que manda la app para acelerar la lectura: se acepta solo con la forma esperada. */
function conocidoDe(b: Record<string, unknown>): Conocido {
  const corto = (v: unknown) => (typeof v === 'string' && v.length <= 200 ? v : undefined);
  const periodos: PeriodosLeidos = {};
  for (const [k, v] of Object.entries((b['periodos'] ?? {}) as Record<string, unknown>)) {
    const fechas = Array.isArray(v) && v.length === 2 && v.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(String(f)));
    if (/^\d+-\d+-\d+$/.test(k) && (v === null || fechas)) periodos[k] = v as PeriodosLeidos[string];
  }
  const categoria = corto(b['categoria']);
  return { nombre: corto(b['nombre']), categoria: categoria && /^[A-K]$/.test(categoria) ? categoria : undefined, actividad: corto(b['actividad']), periodos };
}

const limite = (minutos: number, cuantos: number, error: string, porCuit = false) =>
  rateLimit({
    windowMs: minutos * 60_000, limit: cuantos, standardHeaders: 'draft-8', legacyHeaders: false, message: { error },
    ...(porCuit ? { keyGenerator: (r: Request) => limpiarCuit(String(r.body?.cuit ?? '')) } : {}),
  });

function hayLugar() {
  if (leyendoAhora() >= MAX_LECTURAS) throw new ErrorDePedido('Hay muchas lecturas en curso: probá en unos minutos.', 503);
}

export function crearApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', PROXIES);

  app.get('/api/salud', (_req, res) => void res.json({ ok: true }));

  app.use((req, res, sigue) => {
    // Por acá pasa la clave fiscal: sin HTTPS no se atiende.
    if (PRODUCCION && !req.secure) return void res.status(403).json({ error: 'Solo se atiende por HTTPS.' });
    if (!PRODUCCION && !HOST_PC.test(req.headers.host ?? '')) return void res.status(403).json({ error: 'Pedido no permitido.' });
    const origen = req.headers.origin;
    if (origen && origen !== APP && (PRODUCCION || !EN_LA_PC.test(origen))) return void res.status(403).json({ error: 'Pedido no permitido.' });
    if (PRODUCCION) res.set('Strict-Transport-Security', 'max-age=31536000');
    res.set({ 'Cache-Control': 'no-store', Vary: 'Origin' });
    if (origen) res.set({ 'Access-Control-Allow-Origin': origen, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Max-Age': '600' });
    if (req.method === 'OPTIONS') return void res.status(204).end();
    sigue();
  });
  app.use(limite(1, 300, 'Demasiados pedidos: esperá un minuto.'));
  app.use(express.json({ limit: '300kb' }));

  const demasiados = 'Demasiados intentos: esperá 15 minutos y volvé a probar.';
  // Por IP frena abusos; por CUIT evita que alguien bloquee una cuenta de ARCA probando claves.
  app.post('/api/entrar', limite(15, 10, demasiados), limite(15, 6, demasiados, true), (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const cuit = limpiarCuit(String(b['cuit'] ?? ''));
    if (!cuitValida(cuit)) throw new ErrorDePedido('Ese CUIT no es válido: revisá los números.');
    const clave = b['clave'];
    if (typeof clave !== 'string' || !clave || clave.length > 200) throw new ErrorDePedido('Falta la clave fiscal.');
    hayLugar();
    const { sesion, token } = abrirSesion(cuit);
    void leer(sesion, clave, conocidoDe(b)).catch(() => fallar(sesion));
    res.status(202).json({ token, ...respuesta(sesion) } satisfies RespuestaEntrar);
  });

  const conToken = (f: (s: Sesion, req: Request, res: Response) => unknown) => async (req: Request, res: Response) => {
    const s = sesionDe(req.headers.authorization);
    if (!s) throw new ErrorDePedido('La sesión venció: ingresá de nuevo.', 401);
    await f(s, req, res);
  };

  app.get('/api/lectura', conToken((s, _req, res) => res.json(respuesta(s))));

  app.post('/api/actualizar', conToken((s, req, res) => {
    if (s.lectura.estado === 'leyendo') throw new ErrorDePedido('Ya hay una lectura en curso: esperá a que termine.', 409);
    // Se cerró la sesión de ARCA, o la lectura anterior no llegó a terminar.
    if (!s.arca) throw new ErrorDePedido('La sesión venció: ingresá de nuevo.', 401);
    hayLugar();
    void leer(s, null, conocidoDe((req.body ?? {}) as Record<string, unknown>)).catch(() => fallar(s));
    res.status(202).json(respuesta(s));
  }));

  /** «Cancelar», «Salir» y «Borrar mis datos»: no queda nada de esa visita en la memoria. */
  app.delete('/api/sesion', conToken(async (s, _req, res) => {
    await cerrarSesion(s);
    res.json({ ok: true });
  }));

  // Datos públicos. Volver a consultar ARCA, solo con una sesión abierta.
  app.get('/api/categorias-arca', async (req, res) => void res.json(await categoriasArca(req.query['forzar'] === '1' && !!sesionDe(req.headers.authorization))));

  app.use((_req, res) => void res.status(404).json({ error: 'Esa ruta de la API no existe.' }));
  app.use((e: Error & { status?: number }, _req: Request, res: Response, _sigue: NextFunction) => {
    if (e instanceof ErrorDePedido) return void res.status(e.estado).json({ error: e.message });
    // Sin detalles: el mensaje podría incluir parte de lo que se mandó.
    res.status(e.status ?? 500).json({ error: e.status ? 'Pedido ilegible.' : 'El servidor tuvo un problema: probá en unos minutos.' });
  });
  return app;
}

function fallar(s: Sesion) {
  if (s.lectura.estado === 'leyendo') s.lectura = { ...s.lectura, estado: 'error', error: 'El servidor tuvo un problema: probá en unos minutos.' };
}
