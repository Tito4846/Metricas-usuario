import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { EstadoLectura, Resultado } from '@shared/gestor';
import type { Arca, SesionArca } from './arca/bot';
import { JWT_SECRET, TOKEN_MINUTOS } from './config';

/**
 * Lo que dura una visita, solo en la memoria: cómo va la lectura, su resultado hasta que el celular
 * lo busca, y la sesión de ARCA para poder actualizar sin la clave. Se borra cuando vence el token.
 */
export interface Sesion {
  id: string;
  cuit: string;
  vence: number;
  lectura: EstadoLectura;
  resultado: Resultado | null;
  arca: SesionArca | null;
  /** El Chrome que está leyendo, para poder cancelar. */
  chrome: Arca | null;
}

const EMISOR = 'gestor-metricas';
const sesiones = new Map<string, Sesion>();

export function abrirSesion(cuit: string): { sesion: Sesion; token: string } {
  const sesion: Sesion = { id: randomUUID(), cuit, vence: Date.now() + TOKEN_MINUTOS * 60_000, lectura: { estado: 'leyendo', pasos: [], error: null }, resultado: null, arca: null, chrome: null };
  sesiones.set(sesion.id, sesion);
  // Sin el CUIT adentro: un JWT está firmado, no cifrado.
  return { sesion, token: jwt.sign({}, JWT_SECRET, { algorithm: 'HS256', subject: sesion.id, issuer: EMISOR, expiresIn: TOKEN_MINUTOS * 60 }) };
}

/** null: el token falta, es falso o venció. */
export function sesionDe(autorizacion: string | undefined): Sesion | null {
  const token = /^Bearer (\S+)$/.exec(autorizacion ?? '')?.[1];
  if (!token) return null;
  try {
    const { sub } = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'], issuer: EMISOR }) as jwt.JwtPayload;
    return sesiones.get(sub ?? '') ?? null;
  } catch {
    return null;
  }
}

export const leyendoAhora = () => [...sesiones.values()].filter((s) => s.lectura.estado === 'leyendo').length;

export async function cerrarSesion(s: Sesion): Promise<void> {
  sesiones.delete(s.id);
  if (s.lectura.estado === 'leyendo') s.lectura.estado = 'cancelada';
  await s.chrome?.cerrar();
}

export function limpiarVencidas(ahora = Date.now()) {
  for (const s of sesiones.values()) if (s.vence <= ahora) void cerrarSesion(s);
}
setInterval(limpiarVencidas, 30_000).unref();
