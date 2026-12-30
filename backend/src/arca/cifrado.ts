import { execFile } from 'node:child_process';

/**
 * Cifrado de la clave fiscal (DPAPI de Windows: solo se abren
 * con el mismo usuario en la misma PC, aunque el archivo se copie o lo suba
 * OneDrive).
 */

const ejecutarDpapi = (accion: 'Protect' | 'Unprotect', base64: string) =>
  new Promise<string>((ok, mal) => {
    const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${accion}($b,$null,'CurrentUser')))`;
    // El dato va por la entrada estándar: en los argumentos lo vería cualquier programa.
    const p = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 30_000 }, (e, salida) =>
      e ? mal(new Error('Windows no pudo cifrar o leer los datos de ARCA guardados en esta PC.')) : ok(salida.trim()),
    );
    p.stdin?.on('error', () => undefined);
    p.stdin?.end(base64);
  });
export const cifrar = (t: string) => ejecutarDpapi('Protect', Buffer.from(t, 'utf-8').toString('base64'));
export const descifrar = async (c: string) => Buffer.from(await ejecutarDpapi('Unprotect', c), 'base64').toString('utf-8');
