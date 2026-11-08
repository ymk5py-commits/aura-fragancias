import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { buildCsp, originOf, CSP_REPORT_ONLY, CSP_REPORT_PATH } from '../csp.mjs';

function load(file, imports = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInThisContext(`(function(exports, require) { ${js}\n })`)(exports, name => { assert.ok(name in imports, name); return imports[name]; });
  return exports;
}
const directives = (policy) => Object.fromEntries(policy.split('; ').map((part) => { const [name, ...values] = part.split(' '); return [name, values]; }));

/* ------------------------------------------------------------ la política */
test('la política cierra lo que no se usa y no permite eval en producción', () => {
  const policy = directives(buildCsp());
  assert.deepEqual(policy['default-src'], ["'self'"]);
  assert.deepEqual(policy['object-src'], ["'none'"]);
  assert.deepEqual(policy['base-uri'], ["'self'"]);
  assert.deepEqual(policy['form-action'], ["'self'"]);
  assert.deepEqual(policy['frame-ancestors'], ["'self'"]);
  assert.ok(!policy['script-src'].includes("'unsafe-eval'"));
  assert.ok(!Object.values(policy).flat().includes('*'), 'ninguna directiva abre todo con un asterisco');
  assert.ok(!Object.values(policy).flat().includes('http:'), 'ni todo http');
  // Solo las imágenes se abren a cualquier https: (ver el comentario en csp.mjs); scripts, conexiones y marcos no.
  for (const name of ['script-src', 'connect-src', 'frame-src', 'default-src']) assert.ok(!policy[name].includes('https:'), name);
  assert.ok(policy['script-src'].includes('https://googleads.g.doubleclick.net'));
  assert.deepEqual(policy['report-uri'], [CSP_REPORT_PATH]);
});

test('en desarrollo se permite eval y el recarga en vivo; en producción no', () => {
  const dev = directives(buildCsp({ dev: true }));
  assert.ok(dev['script-src'].includes("'unsafe-eval'"));
  assert.ok(dev['connect-src'].includes('ws://localhost:*'));
  assert.ok(!directives(buildCsp())['connect-src'].some((v) => v.includes('localhost')));
});

test('cada dominio de los píxeles de marketing.ts está permitido en script-src', () => {
  const source = readFileSync(new URL('../src/lib/marketing.ts', import.meta.url), 'utf8');
  const hosts = [...source.matchAll(/script\('[^']+',\s*[`']https:\/\/([^/?`']+)/g)].map((m) => `https://${m[1]}`);
  assert.ok(hosts.length >= 3, `hosts de scripts encontrados: ${hosts}`);
  const scripts = directives(buildCsp())['script-src'];
  for (const host of hosts) assert.ok(scripts.includes(host), `${host} falta en script-src`);
});

test('los orígenes extra se agregan sin repetir y solo si son https o wss', () => {
  const policy = directives(buildCsp({ connect: ['https://db.example.com/ruta?x=1', 'wss://db.example.com', 'https://db.example.com'] }));
  assert.ok(policy['connect-src'].includes('https://db.example.com'));
  assert.ok(policy['connect-src'].includes('wss://db.example.com'));
  assert.equal(new Set(policy['connect-src']).size, policy['connect-src'].length);
  for (const malo of ['http://db.example.com', 'javascript:alert(1)', 'no es una url', '', 'ftp://x.example.com']) {
    assert.throws(() => buildCsp({ connect: [malo] }), /CSP/, malo);
  }
  // Lo que venga de una variable de entorno no puede colar otra directiva en el encabezado.
  assert.equal(originOf('https://db.example.com/x;script-src *'), 'https://db.example.com');
  assert.ok(!buildCsp({ connect: ['https://db.example.com/x;script-src *'] }).includes('script-src *'));
});

test('el encabezado va en modo de prueba y no hay ninguno que bloquee', async () => {
  process.env.NODE_ENV = 'production';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.example.com';
  const { default: config } = await import('../next.config.mjs');
  const rules = await config.headers();
  const all = rules.find((rule) => rule.source === '/(.*)').headers;
  const names = all.map((header) => header.key);
  assert.ok(names.includes(CSP_REPORT_ONLY));
  assert.ok(!names.includes('Content-Security-Policy'), 'al pasar a bloquear, actualizar esta prueba a propósito');
  const value = all.find((header) => header.key === CSP_REPORT_ONLY).value;
  assert.ok(!value.includes("'unsafe-eval'"));
  assert.match(value, /report-uri \/api\/csp-report/);
  // El Supabase propio (lecturas, sesión, fotos y tiempo real) tiene que poder conectarse.
  const connect = directives(value)['connect-src'];
  assert.ok(connect.includes('https://db.example.com') && connect.includes('wss://db.example.com'));
});

/* ------------------------------------------------------------ avisos */
const { parseCspReports, isExtensionNoise, describeViolation } = load('../src/lib/server/cspReport.ts');

test('los avisos de los dos formatos se reducen a lo útil y sin parámetros', () => {
  const legacy = parseCspReports({ 'csp-report': {
    'document-uri': 'https://www.aurafragancias.store/producto/CC007?telefono=0981123456#x',
    'violated-directive': "script-src-elem 'self'", 'effective-directive': 'script-src-elem',
    'blocked-uri': 'https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=ABC&lib=ttq', 'source-file': 'https://www.aurafragancias.store/_next/static/a.js', 'line-number': 12,
  } });
  assert.deepEqual(legacy, [{ directive: 'script-src-elem', blocked: 'https://analytics.tiktok.com/i18n/pixel/events.js', page: 'https://www.aurafragancias.store/producto/CC007', source: 'https://www.aurafragancias.store/_next/static/a.js', line: 12 }]);
  const modern = parseCspReports([{ type: 'csp-violation', body: { documentURL: 'https://www.aurafragancias.store/?q=perfume', effectiveDirective: 'connect-src', blockedURL: 'https://ejemplo.net/collect?id=1', sourceFile: '', lineNumber: 3 } }, { type: 'network-error', body: {} }]);
  assert.equal(modern.length, 1);
  assert.equal(modern[0].page, 'https://www.aurafragancias.store/');
  assert.equal(modern[0].blocked, 'https://ejemplo.net/collect');
  assert.equal(parseCspReports({ 'csp-report': { 'blocked-uri': 'inline', 'document-uri': 'https://x.example/' } })[0].blocked, 'inline');
});

test('los avisos mal formados, enormes o de extensiones del navegador no ensucian el registro', () => {
  for (const basura of [null, 'texto', 5, [], {}, { 'csp-report': 'x' }, [null, 3]]) assert.deepEqual(parseCspReports(basura), []);
  assert.equal(parseCspReports(Array.from({ length: 50 }, () => ({ 'csp-report': { 'blocked-uri': 'inline' } }))).length, 10);
  const largo = parseCspReports({ 'csp-report': { 'blocked-uri': 'https://x.example/' + 'a'.repeat(5000), 'violated-directive': 'x'.repeat(500) } })[0];
  assert.ok(largo.blocked.length <= 200 && largo.directive.length <= 60);
  assert.ok(isExtensionNoise({ blocked: 'chrome-extension://abc/inject.js', source: '' }));
  assert.ok(isExtensionNoise({ blocked: 'inline', source: 'moz-extension://abc/x.js' }));
  assert.ok(!isExtensionNoise({ blocked: 'https://analytics.tiktok.com/x', source: '' }));
  const linea = describeViolation({ directive: 'img-src', blocked: 'a\nb\r[csp-report] falso', page: '', source: '', line: 0 });
  assert.ok(!/[\r\n]/.test(linea), 'una sola línea: nadie puede inventar líneas del registro');
});

/* ------------------------------------------------------------ la ruta */
function route() {
  const logs = [];
  const original = console.warn;
  const module = load('../src/app/api/csp-report/route.ts', {
    '../../../lib/server/capiEvent': load('../src/lib/server/capiEvent.ts'),
    '../../../lib/server/cspReport': { parseCspReports, isExtensionNoise, describeViolation },
    '../../../lib/server/rateLimit': load('../src/lib/server/rateLimit.ts'),
  });
  return { module, logs, capture: () => { console.warn = (line) => logs.push(line); }, restore: () => { console.warn = original; } };
}
const post = (body, headers = {}) => new Request('https://www.aurafragancias.store/api/csp-report', { method: 'POST', headers: { 'content-type': 'application/csp-report', 'x-forwarded-for': '203.0.113.9', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('la ruta anota los avisos reales, ignora las extensiones y no devuelve contenido', async () => {
  const { module, logs, capture, restore } = route();
  capture();
  try {
    const real = await module.POST(post({ 'csp-report': { 'blocked-uri': 'https://analytics.tiktok.com/x.js?a=1', 'effective-directive': 'script-src-elem', 'document-uri': 'https://www.aurafragancias.store/' } }));
    const extension = await module.POST(post({ 'csp-report': { 'blocked-uri': 'chrome-extension://abc/x.js', 'effective-directive': 'script-src-elem' } }));
    const roto = await module.POST(post('{no es json'));
    assert.deepEqual([real.status, extension.status, roto.status], [204, 204, 204]);
    assert.equal(await real.text(), '');
    assert.equal(logs.length, 1);
    assert.match(logs[0], /^\[csp-report\] \{"directive":"script-src-elem","blocked":"https:\/\/analytics\.tiktok\.com\/x\.js"/);
  } finally { restore(); }
});

test('la ruta rechaza cuerpos grandes y corta las ráfagas por IP', async () => {
  const { module, logs, capture, restore } = route();
  capture();
  try {
    assert.equal((await module.POST(post('x'.repeat(17 * 1024), { 'x-forwarded-for': '198.51.100.1' }))).status, 413);
    assert.equal((await module.POST(post('{}', { 'content-length': '99999', 'x-forwarded-for': '198.51.100.2' }))).status, 413);
    const codigos = [];
    for (let i = 0; i < 70; i++) codigos.push((await module.POST(post({ 'csp-report': { 'blocked-uri': 'inline' } }, { 'x-forwarded-for': '198.51.100.3' }))).status);
    assert.equal(codigos.filter((c) => c === 204).length, 60);
    assert.equal(codigos.filter((c) => c === 429).length, 10);
    assert.equal(logs.length, 60, 'lo bloqueado no llega al registro');
    assert.equal((await module.POST(post({}, { 'x-forwarded-for': '198.51.100.4' }))).status, 204, 'otra IP no se ve afectada');
  } finally { restore(); }
});
