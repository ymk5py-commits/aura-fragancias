/**
 * Roles del panel: administradora ('admin') y Caja ('caja').
 * Comprueba qué deja pasar cada capa del servidor a una cuenta de Caja (lo que va en el token lo firma Supabase
 * con el secreto del servidor; acá se firma igual) y cómo lee el panel el rol de la cuenta conectada.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { SignJWT } from 'jose';
import * as jose from 'jose';
import ts from 'typescript';

function load(file, imports = {}) {
  const js = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const all = { jose, ...imports };
  vm.runInThisContext(`(function(exports, require) { ${js}\n })`)(exports, (name) => { assert.ok(name in all, name); return all[name]; });
  return exports;
}

const adminAuth = load('../src/lib/server/adminAuth.ts');
const panel = load('../src/lib/panelAuth.ts');
const CLAVE_DE_PRUEBA = 'valor-de-prueba-solo-para-este-test-123';
process.env.SUPABASE_JWT_SECRET = CLAVE_DE_PRUEBA;

const token = (role, extra = {}) => new SignJWT({ role: 'authenticated', app_metadata: role ? { aura_role: role } : {}, email: `${role || 'sin-rol'}@ejemplo.com`, ...extra })
  .setProtectedHeader({ alg: 'HS256' }).setSubject('u1').setExpirationTime('1h').sign(new TextEncoder().encode(CLAVE_DE_PRUEBA));
const request = async (role, extra) => new Request('https://www.aurafragancias.store/api/admin/x', { method: 'POST', headers: { authorization: `Bearer ${await token(role, extra)}` }, body: '{}' });
const fails = async (promise) => { try { await promise; } catch (e) { return e; } assert.fail('debía fallar'); };

test('el servidor distingue administradora, Caja y cuentas sin rol', async () => {
  assert.equal((await adminAuth.requireStaff(await request('caja'))).role, 'caja');
  assert.equal((await adminAuth.requireStaff(await request('admin'))).role, 'admin');
  assert.equal((await adminAuth.requireAdmin(await request('admin'))).id, 'u1');
  assert.equal((await fails(adminAuth.requireAdmin(await request('caja')))).status, 403, 'la Caja no entra a lo de administradoras');
  for (const sinAcceso of [await request(''), await request('otro'), await request('Caja'), await request('caja', { role: 'anon' })]) {
    assert.equal((await fails(adminAuth.requireStaff(sinAcceso))).status, 403);
  }
  assert.equal((await fails(adminAuth.requireStaff(new Request('https://x.test/', { headers: { authorization: 'Bearer falso' } })))).status, 401);
});

test('en /api/admin/<operación> la Caja solo guarda ventas y gastos', async () => {
  assert.deepEqual([...adminAuth.CAJA_OPERATIONS], ['save-sale', 'save-expense']);
  const ran = []; const actors = [];
  const BORRAR = ['delete-sale', 'delete-expense', 'edit-stock-move', 'delete-stock-move'];
  const ops = Object.fromEntries(['confirm-order', 'cancel-order', 'redeem-gift-card', 'save-sale', 'save-expense', 'cost-recipe', 'cash-opening', 'import-ledger', 'stock-moves', ...BORRAR].map((op) => [op, async (_client, _input, actor) => { ran.push(op); actors.push(actor); return null; }]));
  const refreshed = [];
  const route = load('../src/app/api/admin/[op]/route.ts', {
    'next/cache': { revalidateTag: (tag) => { refreshed.push([tag, ran.at(-1)].join()); } },
    '../../../../lib/server/adminOps': { ADMIN_OPERATIONS: ops },
    '../../../../lib/server/adminAuth': adminAuth,
    '../../../../lib/server/db': { transaction: (fn) => fn({}) },
  });
  const call = async (role, op) => (await route.POST(await request(role), { params: Promise.resolve({ op }) })).status;
  assert.equal(await call('caja', 'save-sale'), 200);
  assert.equal(await call('caja', 'save-expense'), 200);
  for (const op of ['confirm-order', 'cancel-order', 'redeem-gift-card', 'cost-recipe', 'cash-opening', 'import-ledger', 'stock-moves', ...BORRAR]) assert.equal(await call('caja', op), 403, op);
  for (const op of ['confirm-order', 'cost-recipe', ...BORRAR]) assert.equal(await call('admin', op), 200, op);
  assert.deepEqual(ran, ['save-sale', 'save-expense', 'confirm-order', 'cost-recipe', ...BORRAR]);
  assert.ok(actors.every((actor) => typeof actor === 'string' && actor.length > 0), 'cada operación sabe qué cuenta la pidió');
  assert.deepEqual(refreshed, ['stock,save-sale', 'stock,confirm-order', 'stock,delete-sale', 'stock,edit-stock-move', 'stock,delete-stock-move'], 'la tienda relee el stock solo cuando cambió');
});

test('las demás rutas de administración siguen siendo solo de administradoras', async () => {
  // meta-capi (Purchase), search-index y la vista previa de imágenes usan requireAdmin: una cuenta de Caja recibe 403.
  for (const file of ['../src/app/api/search-index/route.ts', '../src/app/api/admin/perfume-art/route.ts', '../src/app/api/meta-capi/route.ts', '../src/app/api/admin/users/route.ts']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(/requireAdmin/.test(source) && !/requireStaff/.test(source), file);
  }
});

test('el panel acepta administradoras y Caja y nadie más', () => {
  assert.equal(panel.panelRole({ app_metadata: { aura_role: 'caja' } }), 'caja');
  assert.equal(panel.panelRole({ app_metadata: { aura_role: 'admin' } }), 'admin');
  for (const sinRol of [null, undefined, {}, { app_metadata: {} }, { app_metadata: { aura_role: 'otro' } }, { app_metadata: { aura_role: 'Caja' } }]) assert.equal(panel.panelRole(sinRol), null);
});
