// Billetera del celular: firmas, pases de Apple, servicio web de Apple, Google Wallet y páginas.
// Corre con: npm run test:wallet (no necesita base ni claves reales).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTs } from './lib/load-ts.mjs';

const SECRET = 'secreto-de-prueba-solo-para-tests-0123456789';
function withEnv(vars, fn) {
  const saved = {};
  for (const [k, v] of Object.entries(vars)) { saved[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  const restore = () => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  try { const r = fn(); if (r && typeof r.then === 'function') return r.finally(restore); restore(); return r; } catch (e) { restore(); throw e; }
}
process.env.WALLET_SECRET = SECRET;
const cfg = loadTs('src/lib/server/walletConfig.ts');

// ---------------------------------------------------------------- Task 3: firmas y configuración
test('firma: estable para la misma entrada y distinta con otro tipo o serial', () => {
  const a = cfg.passToken('loyalty', 'abc');
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.equal(cfg.passToken('loyalty', 'abc'), a);
  assert.notEqual(cfg.passToken('gift', 'abc'), a);
  assert.notEqual(cfg.passToken('loyalty', 'abd'), a);
});

test('firma: un carácter cambiado o un largo distinto no verifica y no lanza', () => {
  const t = cfg.passToken('gift', 'g1');
  assert.equal(cfg.verifyPassToken('gift', 'g1', t), true);
  assert.equal(cfg.verifyPassToken('gift', 'g1', (t[0] === 'a' ? 'b' : 'a') + t.slice(1)), false);
  assert.equal(cfg.verifyPassToken('gift', 'g1', t.slice(1)), false);
  assert.equal(cfg.verifyPassToken('gift', 'g1', ''), false);
  assert.equal(cfg.verifyPassToken('gift', 'g1', undefined), false);
});

test('enlace firmado según el tipo', () => {
  assert.equal(cfg.walletLink('gift', 'g1'), `https://www.aurafragancias.store/billetera/regalo/g1/${cfg.passToken('gift', 'g1')}`);
  assert.equal(cfg.walletLink('loyalty', 'm1'), `https://www.aurafragancias.store/billetera/tarjeta/m1/${cfg.passToken('loyalty', 'm1')}`);
});

test('sin WALLET_SECRET la billetera está apagada y no se firma nada', () => withEnv({ WALLET_SECRET: undefined }, () => {
  assert.deepEqual(cfg.walletEnabled(), { any: false, apple: false, google: false });
  assert.throws(() => cfg.passToken('gift', 'g1'));
  assert.equal(cfg.verifyPassToken('gift', 'g1', 'x'.repeat(64)), false);
}));

test('WALLET_SECRET corto se considera apagado', () => withEnv({ WALLET_SECRET: 'corto' }, () => assert.equal(cfg.walletEnabled().any, false)));

const b64 = (s) => Buffer.from(s).toString('base64');
const appleEnv = { APPLE_PASS_TYPE_ID: 'pass.store.aura.test', APPLE_TEAM_ID: 'TEAM123456', APPLE_PASS_CERT: b64('CERT'), APPLE_PASS_KEY: b64('KEY'), APPLE_WWDR_CERT: b64('WWDR'), APPLE_PASS_KEY_PASSPHRASE: undefined };
test('Apple: null si falta cualquiera de las variables obligatorias', () => {
  withEnv(appleEnv, () => {
    assert.deepEqual(cfg.appleConfig(), { passTypeId: 'pass.store.aura.test', teamId: 'TEAM123456', cert: 'CERT', key: 'KEY', passphrase: undefined, wwdr: 'WWDR' });
    assert.equal(cfg.walletEnabled().apple, true);
  });
  for (const k of ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_PASS_CERT', 'APPLE_PASS_KEY', 'APPLE_WWDR_CERT']) {
    withEnv({ ...appleEnv, [k]: undefined }, () => { assert.equal(cfg.appleConfig(), null, k); assert.equal(cfg.walletEnabled().apple, false); });
  }
});

test('Google: null si falta alguna variable; Apple y Google se apagan sin WALLET_SECRET', () => {
  const g = { GOOGLE_WALLET_ISSUER_ID: '3388000000000000000', GOOGLE_WALLET_SA_EMAIL: 'wallet@proyecto.iam.gserviceaccount.com', GOOGLE_WALLET_SA_KEY: b64('PEM') };
  withEnv(g, () => assert.deepEqual(cfg.googleConfig(), { issuerId: '3388000000000000000', email: 'wallet@proyecto.iam.gserviceaccount.com', key: 'PEM' }));
  withEnv({ ...g, GOOGLE_WALLET_SA_KEY: undefined }, () => assert.equal(cfg.googleConfig(), null));
  withEnv({ ...g, ...appleEnv, WALLET_SECRET: undefined }, () => assert.deepEqual(cfg.walletEnabled(), { any: false, apple: false, google: false }));
});

// ---------------------------------------------------------------- Task 4: pase de Apple
import forge from 'node-forge';
function selfSigned() {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86400000);
  cert.validity.notAfter = new Date(Date.now() + 86400000);
  const attrs = [{ name: 'commonName', value: 'Aura Test' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { cert: forge.pki.certificateToPem(cert), key: forge.pki.privateKeyToPem(keys.privateKey) };
}
const pki = selfSigned();
const appleTestEnv = { APPLE_PASS_TYPE_ID: 'pass.store.aura.test', APPLE_TEAM_ID: 'TEAM123456', APPLE_PASS_CERT: b64(pki.cert), APPLE_PASS_KEY: b64(pki.key), APPLE_WWDR_CERT: b64(pki.cert), APPLE_PASS_KEY_PASSPHRASE: undefined };
const applePass = loadTs('src/lib/server/applePass.ts');
const member = { id: 'a'.repeat(32), name: 'Ana Benítez', phone: '0981123456', stamps: 4, rewardsAvailable: 1, rewardsRedeemed: 0, consentAt: '', createdAt: '', updatedAt: '' };
const now = Date.now();
const card = { id: 'gift1_0_0', code: 'AURA-' + 'B'.repeat(32), orderId: 'gift1', orderCode: 'AURA-GIFT01', customer: 'Luis Pérez', phone: '0981000000', amount: 200000, balance: 150000, activatedAt: now, expiresAt: now + 60 * 86400000, status: 'activa', recipient: 'Ana', sender: 'Luis', message: 'Feliz cumple' };
const field = (json, key) => ['headerFields', 'primaryFields', 'secondaryFields', 'auxiliaryFields', 'backFields'].flatMap((k) => json.storeCard[k] || []).find((f) => f.key === key);

test('Apple: tarjeta de sellos con 4 sellos y su aviso', () => withEnv(appleTestEnv, () => {
  const json = applePass.loyaltyPassJson(member);
  assert.equal(json.serialNumber, member.id);
  assert.equal(json.passTypeIdentifier, 'pass.store.aura.test');
  assert.equal(json.webServiceURL, 'https://www.aurafragancias.store/api/wallet/apple');
  assert.equal(json.authenticationToken, cfg.passToken('loyalty', member.id));
  assert.deepEqual([field(json, 'sellos').value, field(json, 'sellos').changeMessage], ['4 de 6', 'Ya tenés %@ sellos']);
  assert.equal(field(json, 'premios').value, 1);
  assert.equal(json.barcodes[0].message, member.id);
  assert.equal(json.locations, undefined);
  assert.equal(field(json, 'novedad').changeMessage, '%@');
}));

test('Apple: la novedad va al dorso y la ubicación del local solo si está configurada', () => withEnv({ ...appleTestEnv, WALLET_STORE_LAT: '-25.2867', WALLET_STORE_LNG: '-57.6470' }, () => {
  const json = applePass.loyaltyPassJson(member, { title: 'Navidad', body: 'Decants 2x1' });
  assert.equal(field(json, 'novedad').value, 'Navidad: Decants 2x1');
  assert.deepEqual(json.locations, [{ latitude: -25.2867, longitude: -57.647 }]);
}));

test('Apple: Gift Card con saldo, vencimiento y QR del código', () => withEnv(appleTestEnv, () => {
  const json = applePass.giftPassJson(card);
  assert.equal(field(json, 'saldo').value, 'Gs. 150.000');
  assert.equal(field(json, 'saldo').changeMessage, 'Tu saldo ahora es %@');
  assert.ok(field(json, 'vence'));
  assert.equal(json.barcodes[0].message, card.code);
  assert.equal(json.voided, undefined);
  assert.equal(json.expirationDate, new Date(card.expiresAt).toISOString());
  assert.equal(applePass.giftPassJson({ ...card, status: 'anulada' }).voided, true);
  assert.equal(applePass.giftPassJson({ ...card, expiresAt: now - 1 }).voided, true);
}));

test('Apple: el pase firmado es un zip con manifest, firma e imágenes', () => withEnv(appleTestEnv, async () => {
  const zip = await applePass.buildApplePass('loyalty', member);
  assert.ok(Buffer.isBuffer(zip));
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
  const names = zip.toString('latin1');
  for (const name of ['pass.json', 'manifest.json', 'signature', 'icon.png', 'logo@2x.png', 'strip@2x.png']) assert.ok(names.includes(name), name);
}));

test('Apple: sin configuración no se arma el pase', () => withEnv({ APPLE_PASS_CERT: undefined }, async () => {
  await assert.rejects(applePass.buildApplePass('loyalty', member), /Apple Wallet no está configurado/);
}));

// ---------------------------------------------------------------- Task 5: servicio web de Apple y avisos
import http2 from 'node:http2';
const appleService = loadTs('src/lib/server/appleService.ts');
const apns = loadTs('src/lib/server/apns.ts');
function memoryStore() {
  const regs = new Map();
  const passes = new Map([[member.id, { kind: 'loyalty', data: member, updatedAt: 1000 }], [card.id, { kind: 'gift', data: card, updatedAt: 2000 }]]);
  return {
    regs, passes,
    async register(dev, type, serial, push) { const k = `${dev}|${type}|${serial}`; const isNew = !regs.has(k); regs.set(k, push); return isNew; },
    async unregister(dev, type, serial) { regs.delete(`${dev}|${type}|${serial}`); },
    async serialsSince(dev, type, since) {
      const mine = [...regs.keys()].filter((k) => k.startsWith(`${dev}|${type}|`)).map((k) => k.split('|')[2]);
      const changed = mine.filter((s) => passes.has(s) && (!since || passes.get(s).updatedAt > Number(since)));
      return { serials: changed, lastUpdated: String(Math.max(0, ...changed.map((s) => passes.get(s).updatedAt))) };
    },
    async loadPass(kind, serial) { const p = passes.get(serial); return p && p.kind === kind ? { data: p.data, updatedAt: new Date(p.updatedAt) } : null; },
    async pushTokens() { return []; },
    async dropToken() {},
  };
}
const auth = (kind, serial) => new Headers({ authorization: `ApplePass ${cfg.passToken(kind, serial)}` });
const T = 'pass.store.aura.test';
const call = (store, method, path, headers = new Headers(), body = '', query = '') => appleService.handle(method, path.split('/'), headers, body, new URLSearchParams(query), store);

test('Apple web: registro nuevo 201, repetido 200, baja 200', () => withEnv(appleTestEnv, async () => {
  const store = memoryStore();
  const path = `devices/dev1/registrations/${T}/${member.id}`;
  assert.equal((await call(store, 'POST', path, auth('loyalty', member.id), JSON.stringify({ pushToken: 'tok1' }))).status, 201);
  assert.equal((await call(store, 'POST', path, auth('loyalty', member.id), JSON.stringify({ pushToken: 'tok1' }))).status, 200);
  assert.equal(store.regs.get(`dev1|${T}|${member.id}`), 'tok1');
  assert.equal((await call(store, 'DELETE', path, auth('loyalty', member.id))).status, 200);
  assert.equal(store.regs.size, 0);
}));

test('Apple web: token incorrecto, tipo ajeno o pase inexistente dan 401 sin cuerpo', () => withEnv(appleTestEnv, async () => {
  const store = memoryStore();
  const bad = await call(store, 'POST', `devices/dev1/registrations/${T}/${member.id}`, auth('gift', member.id), JSON.stringify({ pushToken: 'tok1' }));
  assert.equal(bad.status, 401);
  assert.equal(bad.body, undefined);
  assert.equal((await call(store, 'POST', `devices/dev1/registrations/pass.otro/${member.id}`, auth('loyalty', member.id), JSON.stringify({ pushToken: 'tok1' }))).status, 401);
  assert.equal((await call(store, 'GET', `passes/${T}/${'c'.repeat(32)}`, auth('loyalty', 'c'.repeat(32)))).status, 401);
  assert.equal(store.regs.size, 0);
}));

test('Apple web: series cambiadas desde una fecha (200) o ninguna (204)', () => withEnv(appleTestEnv, async () => {
  const store = memoryStore();
  await call(store, 'POST', `devices/dev1/registrations/${T}/${member.id}`, auth('loyalty', member.id), JSON.stringify({ pushToken: 'tok1' }));
  const first = await call(store, 'GET', `devices/dev1/registrations/${T}`);
  assert.equal(first.status, 200);
  assert.deepEqual(JSON.parse(first.body), { serialNumbers: [member.id], lastUpdated: '1000' });
  assert.equal((await call(store, 'GET', `devices/dev1/registrations/${T}`, new Headers(), '', 'passesUpdatedSince=1000')).status, 204);
}));

test('Apple web: el pase actualizado se entrega firmado con Last-Modified', () => withEnv(appleTestEnv, async () => {
  const r = await call(memoryStore(), 'GET', `passes/${T}/${card.id}`, auth('gift', card.id));
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'application/vnd.apple.pkpass');
  assert.equal(r.headers['last-modified'], new Date(2000).toUTCString());
  assert.equal(Buffer.from(r.body).subarray(0, 2).toString(), 'PK');
}));

test('Apple web: el registro de errores se recorta y responde 200', () => withEnv(appleTestEnv, async () => {
  const warn = console.warn; const seen = [];
  console.warn = (...a) => seen.push(a.join(' '));
  try { assert.equal((await call(memoryStore(), 'POST', 'log', new Headers(), JSON.stringify({ logs: ['x'.repeat(5000)] }))).status, 200); }
  finally { console.warn = warn; }
  assert.ok(seen.length === 1 && seen[0].length <= 2100);
}));

test('Apple web: ruta desconocida 404', () => withEnv(appleTestEnv, async () => assert.equal((await call(memoryStore(), 'GET', 'otra/cosa')).status, 404)));

test('APNs: 200 cuenta como enviado y 410 como token caído', () => withEnv(appleTestEnv, async () => {
  const server = http2.createServer();
  const seen = [];
  server.on('stream', (stream, headers) => {
    seen.push(headers);
    stream.respond({ ':status': headers[':path'].endsWith('/tok-gone') ? 410 : 200 });
    stream.end();
  });
  await new Promise((r) => server.listen(0, r));
  try {
    const r = await apns.sendApplePush(['tok-ok', 'tok-gone'], cfg.appleConfig(), `http://127.0.0.1:${server.address().port}`);
    assert.deepEqual(r, { sent: 1, gone: ['tok-gone'], failed: 0 });
    assert.equal(seen[0]['apns-topic'], T);
    assert.equal(seen[0][':method'], 'POST');
  } finally { server.close(); }
}));

// ---------------------------------------------------------------- Task 6: Google Wallet
import { generateKeyPairSync } from 'node:crypto';
import { jwtVerify, importSPKI } from 'jose';
const google = loadTs('src/lib/server/googleWallet.ts');
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const googleEnv = { GOOGLE_WALLET_ISSUER_ID: '3388000000000000000', GOOGLE_WALLET_SA_EMAIL: 'wallet@proyecto.iam.gserviceaccount.com', GOOGLE_WALLET_SA_KEY: b64(rsa.privateKey) };
function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => { calls.push({ url: String(url), init }); return handler(String(url), init); };
  fn.calls = calls;
  return fn;
}
const tokenReply = () => new Response(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }), { status: 200 });

test('Google: el enlace de guardado lleva el JWT firmado con la tarjeta de sellos', () => withEnv(googleEnv, async () => {
  const url = await google.googleSaveUrl('loyalty', member);
  assert.match(url, /^https:\/\/pay\.google\.com\/gp\/v\/save\//);
  const { payload } = await jwtVerify(url.split('/save/')[1], await importSPKI(rsa.publicKey, 'RS256'), { audience: 'google' });
  assert.equal(payload.iss, googleEnv.GOOGLE_WALLET_SA_EMAIL);
  assert.equal(payload.typ, 'savetowallet');
  assert.deepEqual(payload.origins, ['https://www.aurafragancias.store']);
  const obj = payload.payload.loyaltyObjects[0];
  assert.equal(obj.id, `3388000000000000000.aura-sellos-${member.id}`);
  assert.equal(obj.classId, '3388000000000000000.aura-sellos');
  assert.equal(obj.loyaltyPoints.balance.int, 4);
  assert.equal(payload.payload.loyaltyClasses[0].id, '3388000000000000000.aura-sellos');
}));

test('Google: la Gift Card lleva el saldo en micros de guaraníes y el código en el QR', () => withEnv(googleEnv, async () => {
  const obj = google.giftObject(card, google.googleConfigOrThrow());
  assert.equal(obj.id, `3388000000000000000.aura-regalo-${card.id}`);
  assert.deepEqual(obj.balance, { micros: '150000000000', currencyCode: 'PYG' });
  assert.equal(obj.barcode.value, card.code);
  assert.equal(obj.state, 'ACTIVE');
  assert.equal(google.giftObject({ ...card, status: 'anulada' }, google.googleConfigOrThrow()).state, 'INACTIVE');
}));

test('Google: dos actualizaciones seguidas piden un solo token; 404 es «missing»', () => withEnv(googleEnv, async () => {
  google.resetGoogleToken();
  const f = fakeFetch((url) => url.includes('oauth2') ? tokenReply() : url.endsWith(card.id) ? new Response('{}', { status: 404 }) : new Response('{}', { status: 200 }));
  assert.equal(await google.googleUpdate('loyalty', member, f), 'ok');
  assert.equal(await google.googleUpdate('gift', card, f), 'missing');
  assert.equal(f.calls.filter((c) => c.url.includes('oauth2')).length, 1);
  const patch = f.calls.find((c) => c.url.includes('/loyaltyObject/'));
  assert.equal(patch.init.method, 'PATCH');
  assert.equal(patch.init.headers.authorization, 'Bearer ya29.test');
}));

test('Google: un 500 lanza sin mostrar la clave; la novedad usa TEXT_AND_NOTIFY', () => withEnv(googleEnv, async () => {
  google.resetGoogleToken();
  const fail = fakeFetch((url) => url.includes('oauth2') ? tokenReply() : new Response('boom', { status: 500 }));
  await assert.rejects(google.googleUpdate('loyalty', member, fail), (e) => /Google Wallet respondió 500/.test(e.message) && !e.message.includes('PRIVATE KEY'));
  const ok = fakeFetch((url) => url.includes('oauth2') ? tokenReply() : new Response('{}', { status: 200 }));
  assert.equal(await google.googleMessage(member.id, { title: 'Navidad', body: 'Decants 2x1' }, ok), 'ok');
  const msg = ok.calls.find((c) => c.url.endsWith('/addMessage'));
  assert.equal(JSON.parse(msg.init.body).message.messageType, 'TEXT_AND_NOTIFY');
  assert.equal(await google.googleExpire(member.id, ok), 'ok');
  assert.equal(JSON.parse(ok.calls.at(-1).init.body).state, 'EXPIRED');
}));

// ---------------------------------------------------------------- Task 8: alta y descarga de pases
const signupMod = loadTs('src/lib/server/walletSignup.ts');
const passRoute = loadTs('src/lib/server/walletPassRoute.ts');
function fakeCreate() {
  const phones = new Map();
  const fn = async ({ name, phone }) => {
    const digits = phone.replace(/\D/g, '').replace(/^595/, '0');
    if (phones.has(digits)) return { exists: true };
    const id = String(phones.size + 1).padStart(32, 'a');
    phones.set(digits, { id, name });
    return { id };
  };
  return fn;
}
const body = (o) => JSON.stringify(o);

test('alta: nueva devuelve el enlace firmado; mismo celular escrito distinto da 409 sin datos', () => withEnv({ WALLET_SECRET: SECRET }, async () => {
  signupMod.resetSignupLimits();
  const create = fakeCreate();
  const ok = await signupMod.signup(body({ name: 'Ana Benítez', phone: '0981 123 456', consent: true }), '1.1.1.1', create);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.url, cfg.walletPath('loyalty', 'a'.repeat(31) + '1'));
  const again = await signupMod.signup(body({ name: 'Otra Persona', phone: '+595 981 123 456', consent: true }), '1.1.1.2', create);
  assert.equal(again.status, 409);
  assert.deepEqual(again.body, { error: 'Ese celular ya tiene tarjeta. Escribinos por WhatsApp y te la reenviamos.' });
}));

test('alta: sin consentimiento, nombre o celular inválido da 400', () => withEnv({ WALLET_SECRET: SECRET }, async () => {
  signupMod.resetSignupLimits();
  const create = fakeCreate();
  assert.equal((await signupMod.signup(body({ name: 'Ana Benítez', phone: '0981123456' }), '2.2.2.2', create)).status, 400);
  assert.equal((await signupMod.signup(body({ name: 'A', phone: '0981123456', consent: true }), '2.2.2.2', create)).status, 400);
  assert.equal((await signupMod.signup(body({ name: 'Ana Benítez', phone: '123', consent: true }), '2.2.2.2', create)).status, 400);
  assert.equal((await signupMod.signup('no es json', '2.2.2.2', create)).status, 400);
  assert.equal((await signupMod.signup('x'.repeat(3000), '2.2.2.2', create)).status, 413);
}));

test('alta: el sexto intento de la misma IP en una hora da 429', () => withEnv({ WALLET_SECRET: SECRET }, async () => {
  signupMod.resetSignupLimits();
  const create = fakeCreate();
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) assert.notEqual((await signupMod.signup(body({ name: 'Ana Benítez', phone: `098100000${i}`, consent: true }), '3.3.3.3', create, t0 + i)).status, 429);
  assert.deepEqual(await signupMod.signup(body({ name: 'Ana Benítez', phone: '0981000009', consent: true }), '3.3.3.3', create, t0 + 10), { status: 429, body: { error: 'Demasiados intentos. Probá de nuevo en un rato.' } });
  assert.equal((await signupMod.signup(body({ name: 'Ana Benítez', phone: '0981000009', consent: true }), '3.3.3.3', create, t0 + 3_600_001)).status, 200);
}));

test('alta: sin WALLET_SECRET da 404', () => withEnv({ WALLET_SECRET: undefined }, async () => {
  assert.equal((await signupMod.signup(body({ name: 'Ana Benítez', phone: '0981123456', consent: true }), '4.4.4.4', fakeCreate())).status, 404);
}));

test('descarga: firma cambiada y serial inexistente dan el mismo 404', () => withEnv({ ...appleTestEnv, ...googleEnv }, async () => {
  const store = memoryStore();
  const good = cfg.passToken('gift', card.id);
  const bad = (good[0] === 'a' ? 'b' : 'a') + good.slice(1);
  const r1 = await passRoute.passDownload('regalo', card.id, bad, false, store);
  const ghost = 'zz_0_0';
  const r2 = await passRoute.passDownload('regalo', ghost, cfg.passToken('gift', ghost), false, store);
  assert.deepEqual([r1.status, r2.status], [404, 404]);
  assert.equal(r1.body, r2.body);
  assert.equal((await passRoute.passDownload('otro', card.id, good, false, store)).status, 404);
}));

test('descarga: Apple devuelve el .pkpass y Google redirige al enlace de guardado', () => withEnv({ ...appleTestEnv, ...googleEnv }, async () => {
  const store = memoryStore();
  const apple = await passRoute.passDownload('tarjeta', member.id, cfg.passToken('loyalty', member.id), false, store);
  assert.equal(apple.status, 200);
  assert.equal(apple.headers['content-type'], 'application/vnd.apple.pkpass');
  const g = await passRoute.passDownload('tarjeta', member.id, cfg.passToken('loyalty', member.id), true, store);
  assert.equal(g.status, 302);
  assert.match(g.headers.location, /^https:\/\/pay\.google\.com\/gp\/v\/save\//);
}));

test('descarga: sin Apple configurado el pase de Apple da 404', () => withEnv({ ...googleEnv, APPLE_PASS_CERT: undefined }, async () => {
  assert.equal((await passRoute.passDownload('tarjeta', member.id, cfg.passToken('loyalty', member.id), false, memoryStore())).status, 404);
}));

// ---------------------------------------------------------------- Task 9: enlace en el WhatsApp de la Gift Card
const voucher = loadTs('src/lib/giftCardVoucher.ts');
test('WhatsApp de la Gift Card: suma el enlace de la billetera solo si existe', () => {
  const withLink = decodeURIComponent(voucher.giftCardWhatsAppUrl(card, 'https://www.aurafragancias.store/billetera/regalo/x/y'));
  assert.match(withLink, /Guardala en tu celular: https:\/\/www\.aurafragancias\.store\/billetera\/regalo\/x\/y/);
  const without = decodeURIComponent(voucher.giftCardWhatsAppUrl(card));
  assert.doesNotMatch(without, /Guardala en tu celular/);
  assert.match(without, /Código: AURA-B/);
});

// ---------------------------------------------------------------- revisión final
test('Google: la novedad usa un id fijo por promo y un 409 (ya enviada) cuenta como ok', () => withEnv(googleEnv, async () => {
  google.resetGoogleToken();
  const f = fakeFetch((url) => url.includes('oauth2') ? tokenReply() : new Response('{}', { status: 409 }));
  assert.equal(await google.googleMessage(member.id, { id: 'p1', title: 'T', body: 'B' }, f), 'ok');
  assert.equal(JSON.parse(f.calls.find((c) => c.url.endsWith('/addMessage')).init.body).message.id, 'novedad-p1');
}));

test('APNs: 400 BadDeviceToken cuenta como token caído', () => withEnv(appleTestEnv, async () => {
  const server = http2.createServer();
  server.on('stream', (stream, headers) => {
    if (headers[':path'].endsWith('/tok-bad')) { stream.respond({ ':status': 400, 'content-type': 'application/json' }); stream.end(JSON.stringify({ reason: 'BadDeviceToken' })); }
    else if (headers[':path'].endsWith('/tok-topic')) { stream.respond({ ':status': 400, 'content-type': 'application/json' }); stream.end(JSON.stringify({ reason: 'TopicDisallowed' })); }
    else { stream.respond({ ':status': 200 }); stream.end(); }
  });
  await new Promise((r) => server.listen(0, r));
  try {
    const r = await apns.sendApplePush(['tok-ok', 'tok-bad', 'tok-topic'], cfg.appleConfig(), `http://127.0.0.1:${server.address().port}`);
    assert.deepEqual(r, { sent: 1, gone: ['tok-bad'], failed: 1 });
  } finally { server.close(); }
}));

test('alta: la IP sale de Cloudflare o del último proxy, no de lo que manda el cliente', () => {
  assert.equal(signupMod.clientIp(new Headers({ 'cf-connecting-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1' })), '9.9.9.9');
  assert.equal(signupMod.clientIp(new Headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 172.18.0.5' })), '172.18.0.5');
  assert.equal(signupMod.clientIp(new Headers()), 'sin-ip');
});

test('alta: tope general de 60 altas por hora aunque cambie la IP', () => withEnv({ WALLET_SECRET: SECRET }, async () => {
  signupMod.resetSignupLimits();
  const create = fakeCreate();
  const t0 = 5_000_000;
  for (let i = 0; i < 60; i++) assert.notEqual((await signupMod.signup(body({ name: 'Ana Benítez', phone: `0982${String(i).padStart(6, '0')}`, consent: true }), `10.0.${i}.1`, create, t0 + i)).status, 429);
  assert.equal((await signupMod.signup(body({ name: 'Ana Benítez', phone: '0983000000', consent: true }), '10.9.9.9', create, t0 + 100)).status, 429);
}));
