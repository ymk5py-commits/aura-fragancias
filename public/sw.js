/* Service worker de Äura: app instalable y una página propia cuando no hay conexión.
   Reglas:
   - Nunca guarda /api/ ni nada que no sea GET del propio sitio (pedidos, pagos, sesión: siempre a la red).
   - El panel (/admin) va siempre a la red; sin conexión muestra /offline, nunca datos guardados.
   - Páginas de la tienda: primero la red; si no hay, la última copia vista; si tampoco, /offline.
   - Archivos de /_next/static (con hash en el nombre): de la caché, porque no cambian.
   - Fotos e íconos propios: la copia guardada al instante y se actualiza por detrás. */
const VERSION = 'aura-v1';
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;
const IMAGES = `${VERSION}-images`;
const OFFLINE_URL = '/offline';
const MAX_PAGES = 40;
const MAX_IMAGES = 120;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(PAGES).then((cache) => cache.addAll([OFFLINE_URL])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => !key.startsWith(`${VERSION}-`)).map((key) => caches.delete(key)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(key);
}

const privatePath = (path) => path.startsWith('/api/') || path.startsWith('/admin') || path.startsWith('/pago') || path === '/sw.js';

async function page(event, url) {
  try {
    const response = (await event.preloadResponse) || (await fetch(event.request));
    if (response.ok && !privatePath(url.pathname) && !url.search.includes('token')) {
      const copy = response.clone();
      event.waitUntil(caches.open(PAGES).then((cache) => cache.put(url.pathname, copy)).then(() => trim(PAGES, MAX_PAGES)));
    }
    return response;
  } catch {
    const cache = await caches.open(PAGES);
    if (!privatePath(url.pathname)) {
      const saved = await cache.match(url.pathname);
      if (saved) return saved;
    }
    return (await cache.match(OFFLINE_URL)) || new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(IMAGES);
  const saved = await cache.match(event.request);
  const network = fetch(event.request).then((response) => {
    if (response.ok) event.waitUntil(cache.put(event.request, response.clone()).then(() => trim(IMAGES, MAX_IMAGES)));
    return response;
  });
  if (saved) { event.waitUntil(network.catch(() => undefined)); return saved; }
  return network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') { event.respondWith(page(event, url)); return; }
  if (privatePath(url.pathname)) return;
  if (url.pathname.startsWith('/_next/static/')) { event.respondWith(cacheFirst(request)); return; }
  if (/^\/(products|brand|icons|editorial|banners)\//.test(url.pathname) || url.pathname.startsWith('/_next/image')) {
    event.respondWith(staleWhileRevalidate(event));
  }
});
