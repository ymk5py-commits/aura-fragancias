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
