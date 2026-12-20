// Reglas de la tarjeta de sellos (src/lib/loyalty.ts). Corre con: npm run test:loyalty
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTs } from './lib/load-ts.mjs';

const loyalty = loadTs('src/lib/loyalty.ts');
const zero = { stamps: 0, rewardsAvailable: 0, rewardsRedeemed: 0 };

test('6 sellos dan un premio y vuelven a cero', () => {
  let s = zero;
  for (let i = 0; i < 6; i++) s = loyalty.addStamp(s);
  assert.deepEqual(s, { stamps: 0, rewardsAvailable: 1, rewardsRedeemed: 0 });
  assert.equal(loyalty.LOYALTY_GOAL, 6);
  assert.equal(loyalty.LOYALTY_REWARD, '1 decant de regalo');
});

test('sumar un sello no cambia el estado de entrada', () => {
  const s = { stamps: 2, rewardsAvailable: 0, rewardsRedeemed: 0 };
  assert.deepEqual(loyalty.addStamp(s), { stamps: 3, rewardsAvailable: 0, rewardsRedeemed: 0 });
  assert.equal(s.stamps, 2);
});

test('quitar sello con sellos resta uno', () => {
  assert.deepEqual(loyalty.removeStamp({ stamps: 3, rewardsAvailable: 0, rewardsRedeemed: 0 }), { state: { stamps: 2, rewardsAvailable: 0, rewardsRedeemed: 0 }, changed: true });
});

test('quitar sello con 0 sellos y premio sin canjear devuelve 5 sellos', () => {
  assert.deepEqual(loyalty.removeStamp({ stamps: 0, rewardsAvailable: 1, rewardsRedeemed: 0 }), { state: { stamps: 5, rewardsAvailable: 0, rewardsRedeemed: 0 }, changed: true });
});

test('quitar sello sin sellos ni premios no cambia nada', () => {
  const r = loyalty.removeStamp({ stamps: 0, rewardsAvailable: 0, rewardsRedeemed: 2 });
  assert.equal(r.changed, false);
  assert.deepEqual(r.state, { stamps: 0, rewardsAvailable: 0, rewardsRedeemed: 2 });
});

test('canjear premio lo pasa a canjeados', () => {
  assert.deepEqual(loyalty.redeemReward({ stamps: 1, rewardsAvailable: 2, rewardsRedeemed: 0 }), { stamps: 1, rewardsAvailable: 1, rewardsRedeemed: 1 });
});

test('canjear sin premio falla', () => assert.throws(() => loyalty.redeemReward({ stamps: 3, rewardsAvailable: 0, rewardsRedeemed: 0 }), /No hay premios/));

test('pedido de solo Gift Card no da sello', () => {
  assert.equal(loyalty.orderEarnsStamp({ items: [{ code: 'GIFT-CARD' }] }), false);
  assert.equal(loyalty.orderEarnsStamp({ items: [{ code: 'GIFT-CARD' }, { code: 'A01' }] }), true);
  assert.equal(loyalty.orderEarnsStamp({ items: [] }), false);
});

test('promo: título 1–40 y texto 1–140', () => {
  assert.equal(loyalty.validatePromo('Hola', 'Texto'), null);
  assert.match(loyalty.validatePromo('x'.repeat(41), 'ok'), /40/);
  assert.match(loyalty.validatePromo('ok', 'x'.repeat(141)), /140/);
  assert.match(loyalty.validatePromo(' ', 'ok'), /título/);
  assert.match(loyalty.validatePromo('ok', '  '), /texto/);
  assert.equal(loyalty.PROMO_INTERVAL_MS, 7 * 24 * 60 * 60 * 1000);
});
