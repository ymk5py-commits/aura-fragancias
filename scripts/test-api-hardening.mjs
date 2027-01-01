import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function load(file, imports = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInThisContext(`(function(exports, require) { ${js}\n })`)(exports, name => { assert.ok(name in imports, name); return imports[name]; });
  return exports;
}
const catalogNotes = load('../src/lib/catalogNotes.ts');
const artwork = load('../src/lib/productArtwork.ts', { './catalogNotes': catalogNotes, './productPhotos': { PRODUCT_PHOTOS: {} } });
const { createRateLimiter } = load('../src/lib/server/rateLimit.ts');
const capi = load('../src/lib/server/capiEvent.ts');
const art = load('../src/lib/server/artworkRequest.ts', { '../productArtwork': artwork, '../catalogNotes': catalogNotes });

/* ------------------------------------------------------------ límite de peticiones */
test('el límite deja pasar hasta el máximo, avisa cuánto esperar y se libera al pasar la ventana', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 3 });
  for (let i = 0; i < 3; i++) assert.equal(limiter.hit('ip', 1000 + i).ok, true);
  const blocked = limiter.hit('ip', 5000);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfter >= 1 && blocked.retryAfter <= 60);
  assert.equal(limiter.hit('otra', 5000).ok, true); // cada IP lleva su cuenta
  assert.equal(limiter.hit('ip', 61_100).ok, true); // pasó la ventana
});

test('la memoria del límite está acotada: con muchas claves se olvida la menos usada', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 1, maxKeys: 3 });
  assert.equal(limiter.hit('a', 1000).ok, true);
  assert.equal(limiter.hit('a', 1001).ok, false);
  for (const k of ['b', 'c', 'd']) limiter.hit(k, 1002);
  assert.equal(limiter.hit('a', 1003).ok, true); // 'a' fue la primera en salir
});

/* ------------------------------------------------------------ eventos para Meta */
const site = ['https://www.aurafragancias.store', 'https://aurafragancias.store'];
const lead = (extra = {}) => ({
  eventName: 'Lead', eventId: 'a1b2c3d4-0000-4000-8000-000000000001', value: 250000, currency: 'PYG',
  contentIds: ['CC007'], contents: [{ id: 'CC007', quantity: 1, item_price: 250000 }], numItems: 1,
  userData: { phone: '0981123456', firstName: 'Ana', city: 'Asunción' },
  eventSourceUrl: 'https://www.aurafragancias.store/producto/CC007', actionSource: 'website', ...extra,
});
const parse = (input, admin = false, now = Date.UTC(2026, 10, 7, 12)) => capi.parseCapiEvent(input, { admin, siteOrigins: site, now });

test('un visitante puede mandar Lead, pero no Purchase ni otros eventos', () => {
  assert.equal(parse(lead()).ok, true);
  const purchase = parse(lead({ eventName: 'Purchase' }));
  assert.deepEqual([purchase.ok, purchase.status], [false, 401]);
  const raro = parse(lead({ eventName: 'CompleteRegistration' }));
  assert.deepEqual([raro.ok, raro.status], [false, 400]);
});

test('con sesión de administradora el panel puede mandar Purchase', () => {
  const result = parse(lead({ eventName: 'Purchase', eventId: 'AURA-ABC123', actionSource: 'physical_store' }), true);
  assert.equal(result.ok, true);
  assert.equal(result.event.actionSource, 'physical_store');
  assert.equal(parse(lead({ actionSource: 'physical_store' }), false).event.actionSource, 'website'); // el visitante no elige
});

test('importes, cantidades, listas y monedas fuera de rango se rechazan', () => {
  for (const mala of [
    { value: -1 }, { value: 2_000_000_000 }, { value: 'mil' }, { value: NaN }, { currency: 'pyg' }, { currency: 'GUARANIES' },
    { numItems: 1.5 }, { numItems: 99_999 }, { eventId: 'x' }, { eventId: 'con espacios y </script>' },
    { contentIds: Array.from({ length: 51 }, (_, i) => `C${i}`) }, { contentIds: ['x'.repeat(65)] },
    { contents: [{ id: 'A', quantity: 0, item_price: 1 }] }, { contents: [{ id: 'A', quantity: 1, item_price: -5 }] },
    { contents: Array.from({ length: 51 }, () => ({ id: 'A', quantity: 1, item_price: 1 })) },
  ]) assert.equal(parse(lead(mala)).ok, false, JSON.stringify(mala).slice(0, 60));
  for (const nada of [null, 'texto', 5, [], undefined]) assert.equal(parse(nada).ok, false);
});

test('los datos dudosos de contacto, de origen y de hora se descartan sin romper el evento', () => {
  const dudoso = parse(lead({
    eventSourceUrl: 'https://sitio-ajeno.example/x', fbp: 'no-es-un-fbp', fbc: '<script>',
    userData: { email: 'sin-arroba', phone: 'x'.repeat(33), firstName: 'Ana', city: '' },
    eventTime: 1,
  }));
  assert.equal(dudoso.ok, true);
  assert.equal(dudoso.event.eventSourceUrl, undefined);
  assert.equal(dudoso.event.fbp, undefined);
  assert.equal(dudoso.event.fbc, undefined);
  assert.deepEqual(dudoso.event.userData, { firstName: 'Ana' });
  assert.equal(dudoso.event.eventTime, Math.floor(Date.UTC(2026, 10, 7, 12) / 1000)); // hora absurda → la actual
  const bueno = parse(lead({ fbp: 'fb.1.1558571054389.1098115397', fbc: 'fb.1.1554763741205.AbCdEf-12_3', eventTime: Math.floor(Date.UTC(2026, 10, 7, 11) / 1000) }));
  assert.equal(bueno.event.fbp, 'fb.1.1558571054389.1098115397');
  assert.equal(bueno.event.fbc, 'fb.1.1554763741205.AbCdEf-12_3');
  assert.equal(bueno.event.eventTime, Math.floor(Date.UTC(2026, 10, 7, 11) / 1000));
  assert.equal(bueno.event.eventSourceUrl, 'https://www.aurafragancias.store/producto/CC007');
});

test('el origen: se frena a otros sitios y a las peticiones marcadas cross-site; sin Origin no se puede distinguir', () => {
  assert.equal(capi.requestOriginAllowed('https://www.aurafragancias.store', 'same-origin', site), true);
  assert.equal(capi.requestOriginAllowed('https://evil.example', 'cross-site', site), false);
  assert.equal(capi.requestOriginAllowed('https://evil.example', null, site), false);
  assert.equal(capi.requestOriginAllowed(null, 'cross-site', site), false);
  assert.equal(capi.requestOriginAllowed(null, null, site), true);
});

test('orígenes permitidos: www, apex y despliegues de Vercel; localhost solo fuera de producción', () => {
  const prod = capi.allowedOrigins('https://www.aurafragancias.store', { NODE_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'aura-fragancias.vercel.app', VERCEL_URL: 'aura-abc.vercel.app' });
  assert.deepEqual(prod.sort(), ['https://aura-abc.vercel.app', 'https://aura-fragancias.vercel.app', 'https://aurafragancias.store', 'https://www.aurafragancias.store'].sort());
  assert.ok(capi.allowedOrigins('https://www.aurafragancias.store', { NODE_ENV: 'development' }).includes('http://localhost:3000'));
  assert.ok(!prod.some((o) => o.includes('localhost')));
});

test('la IP sale del proxy que corresponda, en ese orden', () => {
  const h = (o) => ({ get: (k) => o[k] ?? null });
  const all = { 'x-vercel-forwarded-for': '1.1.1.1, 9.9.9.9', 'cf-connecting-ip': '2.2.2.2', 'x-forwarded-for': '3.3.3.3' };
  assert.equal(capi.clientIp(h(all), true), '1.1.1.1');
  // Fuera de Vercel esa cabecera la escribe el visitante: cambiarla en cada pedido saltearía el límite.
  assert.equal(capi.clientIp(h(all), false), '2.2.2.2');
  assert.equal(capi.clientIp(h({ 'cf-connecting-ip': '2.2.2.2', 'x-forwarded-for': '3.3.3.3' })), '2.2.2.2');
  assert.equal(capi.clientIp(h({ 'x-forwarded-for': '3.3.3.3, 4.4.4.4' })), '3.3.3.3');
  assert.equal(capi.clientIp(h({})), 'desconocida');
});

/* ------------------------------------------------------------ imágenes de perfumes */
const catalogo = [
  { code: 'CC007', notes: ['PERA', 'CANNABIS', 'JENGIBRE'] },
  { code: 'DD203', notes: ['ROSA', 'VAINILLA'] },
  { code: 'CC251', notes: ['BERGAMOTA'] }, // el catálogo completa sus notas verificadas
  { code: 'UU020', notes: [] },
];
const pedido = (code, notes, version = '4', view = null) => art.parseArtworkParams({ code, notes, version, view });

test('una petición mal formada se rechaza antes de tocar el catálogo', () => {
  for (const mala of [
    pedido('cc007', ''), pedido('XX123', ''), pedido('CC12', ''), pedido('CC007', '', '9'), pedido('CC007', '', '4', 'zoom'),
    pedido('CC007', 'pera,pera'), pedido('CC007', 'pera,rosa,vainilla,jengibre'), pedido('CC007', 'inventada'),
  ]) assert.equal(mala, null);
  assert.deepEqual(JSON.parse(JSON.stringify(pedido('CC007', 'pera,cannabis')?.keys)), ['pera', 'cannabis']);
});

test('solo se dibujan perfumes del catálogo: un código inventado no cuesta CPU', () => {
  assert.equal(art.resolveCatalogArtwork(pedido('CC999', ''), catalogo).kind, 'notfound');
  assert.equal(art.resolveCatalogArtwork(pedido('UU020', ''), catalogo).kind, 'render');
});

test('si las notas pedidas no son las del catálogo, se redirige a la URL correcta (y no se dibuja otra variante)', () => {
  const r = art.resolveCatalogArtwork(pedido('CC007', 'rosa,vainilla', '4', 'cutout'), catalogo);
  assert.equal(r.kind, 'redirect');
  // El orden canónico es el de las reglas del catálogo (pera, jengibre, cannabis), no el que escriba quien pide.
  assert.equal(r.location, '/api/perfume-art/CC007?v=4&notes=pera%2Cjengibre%2Ccannabis&view=cutout');
  assert.equal(art.resolveCatalogArtwork(pedido('CC007', 'pera,jengibre,cannabis'), catalogo).kind, 'render');
  assert.equal(art.resolveCatalogArtwork(pedido('CC007', 'pera,cannabis,jengibre'), catalogo).kind, 'redirect'); // mismo conjunto, otro orden
  assert.equal(art.resolveCatalogArtwork(pedido('CC251', 'bergamota'), catalogo).kind, 'redirect'); // faltan las notas verificadas
});

test('las URLs que arma la propia tienda nunca se redirigen ni se rechazan', () => {
  for (const producto of catalogo) {
    const url = new URL(artwork.productArtworkUrl({ ...producto, imageUrl: '' }), 'https://x.example');
    const code = decodeURIComponent(url.pathname.split('/').pop());
    const parsed = art.parseArtworkParams({ code, notes: url.searchParams.get('notes'), version: url.searchParams.get('v'), view: url.searchParams.get('view') });
    assert.ok(parsed, url.href);
    assert.equal(art.resolveCatalogArtwork(parsed, catalogo).kind, 'render', url.href);
  }
});

/* ------------------------------------------------------------ versión del panel */
test('el panel no se guarda en el navegador: se arma en cada visita', () => {
  // Como página fija salía con stale-while-revalidate de un año y Safari abría la versión anterior.
  assert.match(readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8'), /^export const dynamic = 'force-dynamic';$/m);
});

test('el panel avisa que hay versión nueva solo cuando sabe las dos y son distintas', () => {
  const { panelVersion, isNewVersion } = load('../src/lib/panelVersion.ts');
  assert.equal(panelVersion({ SOURCE_COMMIT: 'fa9d593c26b112c523fbd9c04ca1d6e22c2c99b4' }), 'fa9d593c26b1');
  for (const env of [{}, { SOURCE_COMMIT: '' }, { SOURCE_COMMIT: 'HEAD' }, { SOURCE_COMMIT: 'unknown' }]) assert.equal(panelVersion(env), '');
  assert.equal(isNewVersion('fa9d593c26b1', '30c71ff8c2d4'), true);
  assert.equal(isNewVersion('fa9d593c26b1', 'fa9d593c26b1'), false);
  for (const latest of ['', undefined, null, 5, '<html>', {}]) assert.equal(isNewVersion('fa9d593c26b1', latest), false);
  assert.equal(isNewVersion('', 'fa9d593c26b1'), false);
});
