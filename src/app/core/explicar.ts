import { HttpErrorResponse } from '@angular/common/http';

/** Un problema contado para quien usa la app: qué pasó y qué hacer. */
export interface Explicacion {
  titulo: string;
  detalle: string;
}

interface Regla {
  si: RegExp;
  titulo: string;
  detalle: string | ((m: RegExpMatchArray, texto: string) => string);
}

/** De lo más específico a lo más general. */
const REGLAS: Regla[] = [
  {
    si: /arca (no acept[óo]|rechaz[óo])/i,
    titulo: 'ARCA no aceptó la clave',
    detalle: (_m, texto) => texto,
  },
  {
    si: /falta la clave fiscal|tiene la clave fiscal cargada/i,
    titulo: 'Falta la clave fiscal',
    detalle: (_m, texto) => texto,
  },
  {
    si: /archivo de mis comprobantes cambi[óo]/i,
    titulo: 'No se pudo leer el archivo de ARCA',
    detalle: (_m, texto) => texto,
  },
  {
    si: /ya hay un (procesamiento|reporte|lectura) en curso|ejecuci[óo]n en curso/i,
    titulo: 'Ya se están leyendo tus datos',
    detalle: 'Esperá a que termine la que está en curso.',
  },
  {
    si: /executable doesn'?t exist|chrome.*(no|not).*(instal|found|encontr)|falta google chrome/i,
    titulo: 'Falta Google Chrome',
    detalle: 'Instalá Google Chrome en esta computadora y volvé a intentar.',
  },
  {
    si: /target.*closed|browser has been closed|context.*closed|page.*closed|se cerr[óo] (el navegador|chrome)/i,
    titulo: 'Se cerró el Chrome del bot',
    detalle: 'El navegador se cerró mientras leía tus datos. Volvé a intentar.',
  },
  {
    si: /timeout|timed out|net::|err_(internet|name|connection|network|timed)/i,
    titulo: 'ARCA tardó demasiado en responder',
    detalle: 'Revisá la conexión a internet y volvé a intentar.',
  },
];

/** Señales de un mensaje pensado para programadores, no para el usuario. */
const TECNICO = /is not defined|undefined|null|cannot read|stack|\bat \w+ \(|locator|selector|waiting for|evaluate|exception|errno|ECONN|status code|=>|\{|\}|https?:\/\//i;

export function explicar(error: unknown): Explicacion {
  if (error instanceof HttpErrorResponse && error.status === 0) {
    return {
      titulo: 'No se pudo conectar con el servidor',
      detalle: 'Fijate que el servidor esté abierto en la PC y que estés en el mismo Wi-Fi, y volvé a intentar.',
    };
  }
  const texto = textoDe(error).trim();
  for (const r of REGLAS) {
    const m = texto.match(r.si);
    if (m) return { titulo: r.titulo, detalle: typeof r.detalle === 'string' ? r.detalle : r.detalle(m, texto) };
  }
  if (!texto || TECNICO.test(texto) || texto.length > 180) {
    return {
      titulo: 'Ocurrió un problema inesperado',
      detalle: 'Volvé a intentar. Si vuelve a pasar, avisá a quien te dio la aplicación.',
    };
  }
  return { titulo: 'No se pudo completar', detalle: texto };
}

function textoDe(e: unknown): string {
  if (e instanceof HttpErrorResponse) return e.error?.error ?? e.message ?? '';
  if (e instanceof Error) return e.message;
  return typeof e === 'string' ? e : '';
}
