import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MetricasCliente } from '@shared/models';
import type { Perfil } from '@shared/gestor';
import { cifrar, descifrar } from '../arca/cifrado';
import { DATA_DIR } from '../config';

/**
 * La persona que usa la app: su CUIT, su clave fiscal y lo último que se leyó.
 * Vive en la memoria; pasa al disco (perfil.json) solo si dio permiso, con la clave cifrada.
 */

const RUTA = join(DATA_DIR, 'perfil.json');
/** Lo que se borra con «Borrar mis datos». */
const PROPIOS = ['perfil.json', 'perfil.json.nuevo', 'periodos', 'diagnostico'];
export const CARPETA_DIAGNOSTICO = join(DATA_DIR, 'diagnostico');

export const puedeGuardar = process.platform === 'win32';

export interface Sesion {
  cuit: string;
  nombre: string;
  categoria?: string;
  actividad?: string;
  /** null: ARCA la rechazó. */
  clave: string | null;
  guardar: boolean;
  metricas: MetricasCliente | null;
}

type Archivo = Omit<Sesion, 'clave' | 'guardar'> & { permiso: string; clave_cifrada: string | null };

let sesion: Sesion | null = null;
let cifrada: { clave: string; texto: string } | null = null;
let permiso = '';

export const sesionActual = () => sesion;

export const perfil = (): Perfil | null =>
  sesion && { cuit: sesion.cuit, nombre: sesion.nombre, categoria: sesion.categoria, actividad: sesion.actividad, guardado: sesion.guardar, tieneClave: !!sesion.clave };

/** Lo guardado la última vez. Si el archivo está dañado, falla en vez de pisarlo. */
export async function cargar(): Promise<void> {
  const t = await readFile(RUTA, 'utf-8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  if (!t) return;
  const { permiso: cuando, clave_cifrada, ...datos } = JSON.parse(t) as Archivo;
  // En otra PC o con otro usuario no se puede abrir: se vuelve a pedir.
  const clave = clave_cifrada ? await descifrar(clave_cifrada).catch(() => null) : null;
  permiso = cuando;
  cifrada = clave && clave_cifrada ? { clave, texto: clave_cifrada } : null;
  sesion = { ...datos, clave, guardar: true };
}

/** Reemplaza la sesión. Sin permiso, no queda nada suyo en el disco. */
export async function guardarSesion(s: Sesion): Promise<void> {
  if (!s.guardar) {
    await borrarDelDisco();
    sesion = s;
    return;
  }
  if (!puedeGuardar) throw new Error('Los datos solo se pueden guardar en Windows.');
  if (s.clave && cifrada?.clave !== s.clave) cifrada = { clave: s.clave, texto: await cifrar(s.clave) };
  if (!permiso) permiso = new Date().toISOString();
  const { clave, guardar: _, ...datos } = s;
  const archivo: Archivo = { ...datos, permiso, clave_cifrada: clave ? cifrada!.texto : null };
  await mkdir(DATA_DIR, { recursive: true });
  // Primero al costado: si se corta la luz no queda un archivo a medias.
  await writeFile(`${RUTA}.nuevo`, JSON.stringify(archivo, null, 2), 'utf-8');
  await rename(`${RUTA}.nuevo`, RUTA);
  sesion = s;
}

async function borrarDelDisco(): Promise<void> {
  permiso = '';
  cifrada = null;
  await Promise.all(PROPIOS.map((n) => rm(join(DATA_DIR, n), { recursive: true, force: true })));
}

/** «Borrar mis datos»: del disco y de la memoria. */
export async function olvidar(): Promise<void> {
  await borrarDelDisco();
  sesion = null;
}
