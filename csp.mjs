// Content-Security-Policy de Aura, hoy en MODO DE PRUEBA (Content-Security-Policy-Report-Only):
// el navegador no bloquea nada, solo avisa qué bloquearía (consola del navegador y /api/csp-report).
// next.config.mjs la usa y scripts/test-csp.mjs la comprueba, así hay una sola copia.
//
// Límite honesto: Next mete scripts en línea para arrancar la página, así que script-src necesita
// 'unsafe-inline'. La política frena scripts de dominios no listados, <base>, plugins, formularios
// hacia afuera y conexiones a servidores ajenos, pero NO frena un script en línea inyectado. Eso
// exigiría nonces, y los nonces obligan a renderizar cada página en cada visita (se pierde la caché).

export const CSP_REPORT_ONLY = 'Content-Security-Policy-Report-Only';
export const CSP_REPORT_PATH = '/api/csp-report';

// Lo que cargan los tres píxeles (src/lib/marketing.ts) una vez que la persona acepta las cookies.
const GOOGLE_TAG = {
  // googleads.g.doubleclick.net: lo carga gtag.js para medir conversiones de Google Ads (comprobado en el navegador).
  script: ['https://www.googletagmanager.com', 'https://www.googleadservices.com', 'https://googleads.g.doubleclick.net'],
  connect: ['https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://*.googletagmanager.com', 'https://www.google.com', 'https://*.doubleclick.net'],
};
const META_PIXEL = {
  script: ['https://connect.facebook.net'],
  connect: ['https://www.facebook.com', 'https://connect.facebook.net'],
};
const TIKTOK_PIXEL = {
  script: ['https://analytics.tiktok.com'],
  connect: ['https://analytics.tiktok.com', 'https://analytics-ipv6.tiktokw.us'],
};
const TRACKERS = [GOOGLE_TAG, META_PIXEL, TIKTOK_PIXEL];

const unique = (list) => [...new Set(list)];
const collect = (key) => TRACKERS.flatMap((tracker) => tracker[key]);

/** Un origen que viene de la configuración (por ejemplo la URL de Supabase): solo https/wss, sin nada más. */
export function originOf(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    throw new Error(`CSP: origen inválido: ${value}`);
  }
  if (!['https:', 'wss:'].includes(url.protocol) || !url.hostname) throw new Error(`CSP: solo se aceptan https o wss: ${value}`);
  return url.origin;
}

export function buildCsp({ dev = false, connect = [], reportUri = CSP_REPORT_PATH } = {}) {
  const self = "'self'";
  const extraConnect = connect.map(originOf);
  const directives = {
    'default-src': [self],
    'base-uri': [self],
    'object-src': ["'none'"],
    'frame-ancestors': [self],
    'form-action': [self],
    // En desarrollo React necesita eval; en producción no.
    'script-src': unique([self, "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), ...collect('script')]),
    'style-src': [self, "'unsafe-inline'"],
    // Cualquier https: los píxeles de Google piden imágenes a dominios de cada país (www.google.com.py,
    // .com.br, .com.ar…) que no se pueden listar uno por uno, y quedarse sin ellos en silencio cuesta
    // medición de anuncios. Una imagen no ejecuta código: es el lugar con menos riesgo para abrir.
    'img-src': [self, 'data:', 'blob:', 'https:'],
    'font-src': [self, 'data:'],
    'media-src': [self, 'blob:'],
    'connect-src': unique([self, ...collect('connect'), ...extraConnect, ...(dev ? ['ws://localhost:*', 'http://localhost:*'] : [])]),
    'frame-src': [self],
    'worker-src': [self, 'blob:'],
    'manifest-src': [self],
    'report-uri': [reportUri],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}
