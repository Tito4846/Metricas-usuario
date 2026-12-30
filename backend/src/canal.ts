import express from 'express';
import { abrirSobre, cerrarSobre, PARA_PEDIDO, paraRespuesta, VIGENCIA_MS, type Pedido, type Sobre } from '@shared/canal';

/**
 * La puerta para el celular: abre los sobres cifrados y pasa el pedido a la API de esta PC, que
 * sigue sin atender a nadie de afuera. Lo que no se puede abrir con el código se rechaza sin detalles.
 */
export function crearCanal(clave: CryptoKey, api: string) {
  const vistos = new Map<string, number>();
  const canal = express();
  canal.disable('x-powered-by');
  canal.use(express.json({ limit: '20kb' }));

  canal.post('/canal', async (req, res) => {
    let p: Pedido;
    try {
      p = await abrirSobre<Pedido>(clave, PARA_PEDIDO, req.body as Sobre);
    } catch {
      return void res.status(403).json({ error: 'El código no coincide con el de la PC.' });
    }
    const ahora = Date.now();
    for (const [id, hora] of vistos) if (ahora - hora > 2 * VIGENCIA_MS) vistos.delete(id);
    if (Math.abs(ahora - p.hora) > VIGENCIA_MS) return void res.status(409).json({ error: 'La hora del celular y la de la PC no coinciden: ponelas en automático.' });
    if (vistos.has(p.id)) return void res.status(409).json({ error: 'Pedido repetido.' });
    vistos.set(p.id, ahora);

    const responder = async (estado: number, cuerpo: unknown) => res.json(await cerrarSobre(clave, paraRespuesta(p.id), { estado, cuerpo }));
    const url = new URL(p.ruta, api);
    if (url.origin !== new URL(api).origin || !url.pathname.startsWith('/api/')) return void (await responder(404, { error: 'Esa ruta de la API no existe.' }));
    try {
      const r = await fetch(url, { method: p.metodo, headers: { 'Content-Type': 'application/json' }, body: p.cuerpo == null ? undefined : JSON.stringify(p.cuerpo) });
      await responder(r.status, await r.json());
    } catch {
      await responder(503, { error: 'El lector de ARCA no está abierto en la PC.' });
    }
  });

  canal.use((_req, res) => void res.status(404).end());
  // Un cuerpo ilegible: sin mostrar detalles del programa.
  canal.use((_e: unknown, _req: express.Request, res: express.Response, _sigue: express.NextFunction) => void res.status(400).json({ error: 'Pedido ilegible.' }));
  return canal;
}
