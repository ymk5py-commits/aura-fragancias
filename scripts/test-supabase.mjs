/**
 * Pruebas de la base de datos de Aura (Supabase/Postgres):
 *  1) Permisos (RLS): lo que puede y no puede hacer un visitante, un usuario común y un admin.
 *  2) Transacciones del panel (src/lib/server/adminOps.ts): caja, pedidos, importación y Gift Cards.
 * Reemplaza a scripts/test-rules.mjs (reglas de Firestore). Cubre los mismos casos.
 *
 * Corre contra un Postgres desechable:  npm run test:db   (usa Docker o, si no hay, el servidor por ssh)
 * o con tu propia base vacía:           TEST_DATABASE_URL=postgres://... node --test scripts/test-supabase.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after, before } from 'node:test';
import pg from 'pg';
import { loadTs } from './lib/load-ts.mjs';

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.log('Sin TEST_DATABASE_URL: se omiten. Usá `npm run test:db`.');
  process.exit(0);
}
process.env.DATABASE_URL = url;

const db = new pg.Pool({ connectionString: url, max: 8 });
const ops = loadTs('src/lib/server/adminOps.ts');
const { transaction } = loadTs('src/lib/server/db.ts');
const { saleFromRow } = loadTs('src/lib/supabaseMap.ts');
const erpModel = loadTs('src/lib/erp.ts');
const run = (name, input) => transaction((client) => ops[name](client, input));

// ---------------------------------------------------------------- utilidades
const JSON_COLUMNS = new Set(['items', 'costs', 'recipe', 'invoice', 'pagopar_payment']);
async function insert(client, table, row, suffix = '') {
  const cols = Object.keys(row);
  const values = cols.map((c) => (JSON_COLUMNS.has(c) && row[c] !== null ? JSON.stringify(row[c]) : row[c]));
  return client.query(`insert into public.${table} (${cols.map((c) => `"${c}"`).join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) ${suffix}`, values);
}

async function as(role, claims, fn) {
  const client = await db.connect();
  try {
    await client.query('begin');
    await client.query(`set local role ${role}`);
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    return await fn(client);
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}
const anon = (fn) => as('anon', { role: 'anon' }, fn);
const admin = (fn) => as('authenticated', { role: 'authenticated', sub: '00000000-0000-0000-0000-0000000000aa', app_metadata: { aura_role: 'admin' } }, fn);
const user = (fn) => as('authenticated', { role: 'authenticated', sub: '00000000-0000-0000-0000-0000000000bb', app_metadata: {} }, fn);
const caja = (fn) => as('authenticated', { role: 'authenticated', sub: '00000000-0000-0000-0000-0000000000cc', app_metadata: { aura_role: 'caja' } }, fn);

/** Una fila tal como la devuelve PostgREST (fechas con microsegundos), lista para editar en el panel. */
async function saleAsClient(id) {
  const { rows } = await db.query('select to_jsonb(s) as j from public.sales s where id = $1', [id]);
  return saleFromRow(rows[0].j);
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const count = async (table, where = 'true', params = []) => Number((await one(`select count(*)::int as n from public.${table} where ${where}`, params)).n);

const pedido = {
  order_id: 'AURA-TEST01', status: 'pendiente', name: 'Cliente Prueba', phone: '0981123456', address: 'Calle 123',
  city_and_neighborhood: 'Asunción', subtotal: 250000, discount_percent: 0, discount_amount: 0, total: 250000, free_shipping: false,
  items: [{ code: 'A01', name: 'Perfume', size: '50ml', price: 250000, quantity: 1 }], payment_method: 'tarjeta',
};
const hex32 = (n) => String(n).padStart(32, '0').replace(/[^0-9]/g, '0');
const incidente = { source: 'pago-tarjeta', message: 'No pudimos generar el link de pago.', detail: 'HTTP 502', order_id: 'AURA-TEST01', payment_method: 'tarjeta', total: 250000, customer_name: 'Cliente Prueba', customer_phone: '0981123456', user_agent: 'Mozilla/5.0', page: '/', created_at: Date.now(), seen: false };
const venta = { id: 's1', date: '2026-10-04', customer: 'Prueba', phone: '', channel: 'WhatsApp', paymentMethod: 'Transferencia', status: 'pagada', items: [{ code: 'A01', name: 'Perfume', size: '30 ML', quantity: 1, unitPrice: 70000, unitCost: 14898 }], discount: 0, deliveryCharged: 0, deliveryActual: 0, otherCosts: 0, bags: 1, bagCost: 1300, collected: 70000, notes: '' };
const gasto = { id: 'e1', date: '2026-10-04', type: 'Operativo', category: 'Internet', description: 'Plan del negocio', payee: '', amount: 214914, paymentMethod: 'Transferencia', status: 'pagado', notes: '' };

let migrated;
before(async () => {
  await db.query('drop schema if exists public cascade; create schema public;');
  await db.query(readFileSync('supabase/tests/stub-supabase.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/001_esquema.sql', 'utf8'));
  // Usuario de la web (en producción lo crea 003_usuario_servidor.sql) y la función que cierra sesiones de GoTrue.
  await db.query("do $$ begin create role aura_server login bypassrls; exception when duplicate_object then null; end $$; grant usage on schema public to aura_server");
  await db.query(readFileSync('supabase/migrations/004_cerrar_sesiones.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/005_cuentas_caja.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/006_ventas_pendientes.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/007_stock.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/008_stock_decimales.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/009_borrar_y_corregir.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/002_storage.sql', 'utf8'));
  await db.query(readFileSync('supabase/migrations/010_comprobantes_privados.sql', 'utf8'));
  // Con solo el paso 1 aplicado, la tienda anterior tiene que seguir vendiendo y subiendo comprobantes.
  await anon((c) => insert(c, 'orders', { id: hex32(900), ...pedido, receipt_url: 'https://db.ejemplo.test/x.jpg' }));
  await anon((c) => c.query("insert into storage.objects (bucket_id, name) values ('comprobantes', 'AURA-TEST01-1234567890-foto.jpg')"));
  await db.query(readFileSync('supabase/migrations/011_cerrar_comprobantes.sql', 'utf8'));
  // Bolsas aparte: con los costos de producción del 31 dic 2026 (la bolsa dentro de cada presentación) y una venta de antes.
  const pack = (bottle, box, label, largeLabel, other, bag) => ({ bottle, box, label, largeLabel, other, bag });
  const recipe = { essencePercent: 30, fixativePercent: 5, essenceRate: 550, fixativeRate: 120, alcoholRate: 24, prices: { '100 ML': 120000, TESTER: 6000 },
    packaging: { TESTER: pack(0, 0, 0, 0, 2500, 0), '10 ML': pack(5200, 0, 0, 0, 200, 1200), '30 ML': pack(6300, 1900, 400, 0, 600, 1200), '50 ML': pack(8500, 1900, 400, 857, 0, 1200), '100 ML': pack(9000, 1900, 400, 857, 0, 1200) } };
  await db.query("insert into public.sales_config (id, costs, recipe) values ('costs', $1, $2)", [{ '10 ML': 8466, '30 ML': 15998, '50 ML': 22187, '100 ML': 32017, TESTER: 2500 }, recipe]);
  await db.query(`insert into public.sales (id, date, customer, phone, channel, payment_method, status, items, collected) values ('vieja', '2026-12-01', '', '', 'WhatsApp', 'Efectivo', 'pagada', '[{"code":"A01","unitCost":15998}]', 70000)`);
  await db.query(readFileSync('supabase/migrations/012_bolsas_aparte.sql', 'utf8'));
  migrated = { config: await one("select costs, recipe from public.sales_config where id = 'costs'"), sale: await one("select * from public.sales where id = 'vieja'") };
  await db.query("delete from public.sales_config; delete from public.sales where id = 'vieja'");
  await db.query("insert into public.products (id, code, name, visible) values ('A01','A01','Visible',true), ('H01','H01','Oculto',false)");
  await db.query("insert into public.settings (id, data) values ('site', '{\"price30\":70000}')");
});
after(async () => { await db.end(); await transaction(async () => undefined).catch(() => undefined); process.exit(process.exitCode || 0); });

// ================================================================= tienda sin login
test('tienda: un visitante guarda un pedido válido', () => anon((c) => insert(c, 'orders', { id: hex32(1), ...pedido })));
test('tienda: rechaza un pedido con estado inventado', () => assert.rejects(anon((c) => insert(c, 'orders', { id: hex32(2), ...pedido, status: 'pagado' })), /row-level security/));
test('tienda: no puede mandar un pedido ya pagado ni con datos de cobro', async () => {
  await assert.rejects(anon((c) => insert(c, 'orders', { id: hex32(3), ...pedido, paid_at: 1 })), /row-level security/);
  await assert.rejects(anon((c) => insert(c, 'orders', { id: hex32(4), ...pedido, pagopar_payment: { monto: '1' } })), /row-level security/);
});
test('tienda: el id tiene que ser de 32 caracteres hex y los pedidos vacíos o gigantes se rechazan', async () => {
  await assert.rejects(anon((c) => insert(c, 'orders', { id: 'hack', ...pedido })), /row-level security/);
  await assert.rejects(anon((c) => insert(c, 'orders', { id: hex32(5), ...pedido, items: [] })), /check constraint/);
  await assert.rejects(anon((c) => insert(c, 'orders', { id: hex32(6), ...pedido, address: 'x'.repeat(400) })), /check constraint/);
});
test('comprobantes: el visitante no puede escribir la ruta ni una dirección en su pedido', async () => {
  const path = `${hex32(7)}/00000000-0000-4000-8000-000000000001.jpg`;
  await assert.rejects(anon((c) => insert(c, 'orders', { id: hex32(7), ...pedido, receipt_path: path })), /row-level security/);
  await assert.rejects(anon((c) => insert(c, 'orders', { id: hex32(7), ...pedido, receipt_url: 'https://ajeno.test/x' })), /row-level security/);
});
test('comprobantes: la carpeta es privada; nadie sube ni borra desde el navegador y solo mira el admin', async () => {
  const bucket = await one("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'comprobantes'");
  assert.deepEqual([bucket.public, Number(bucket.file_size_limit), bucket.allowed_mime_types], [false, 5242880, ['image/jpeg', 'application/pdf']]);
  assert.equal((await one("select public from storage.buckets where id = 'products'")).public, true); // las fotos de la tienda no cambian
  const add = "insert into storage.objects (bucket_id, name) values ('comprobantes', 'AURA-TEST01-1234567890-foto.jpg')";
  await db.query(add);
  try {
    for (const who of [anon, user, caja, admin]) await assert.rejects(who((c) => c.query(add)), /row-level security/);
    const seen = (who) => who(async (c) => (await c.query("select 1 from storage.objects where bucket_id = 'comprobantes'")).rowCount);
    assert.deepEqual([await seen(anon), await seen(user), await seen(caja), await seen(admin)], [0, 0, 0, 1]);
    assert.equal(await admin(async (c) => (await c.query("delete from storage.objects where bucket_id = 'comprobantes'")).rowCount), 0);
  } finally {
    await db.query("delete from storage.objects where bucket_id = 'comprobantes'");
  }
});
test('comprobantes: el servidor anota uno por pedido, solo en pedidos recientes, pendientes y sin otro comprobante', async () => {
  const { attachReceipt, requireWaitingOrder } = loadTs('src/lib/server/receiptUpload.ts');
  const pdf = () => new Request('http://localhost/', { method: 'POST', body: Buffer.from('%PDF-1.4\n%%EOF') });
  const stored = new Set();
  const store = { put: async (path) => { stored.add(path); }, remove: async (path) => { stored.delete(path); } };
  const id = hex32(8);
  await insert(db, 'orders', { id, ...pedido });
  await requireWaitingOrder(id, db);
  const results = await Promise.allSettled([attachReceipt(pdf(), id, db, store), attachReceipt(pdf(), id, db, store)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  const { receipt_path: saved } = await one('select receipt_path from public.orders where id = $1', [id]);
  assert.deepEqual([...stored], [saved]); // del que llegó segundo no queda ningún archivo
  await assert.rejects(requireWaitingOrder(id, db), /no espera/);

  await insert(db, 'orders', { id: hex32(9), ...pedido, status: 'cancelado' });
  await insert(db, 'orders', { id: hex32(10), ...pedido, receipt_url: 'https://db.ejemplo.test/x' });
  await insert(db, 'orders', { id: hex32(11), ...pedido, created_at: new Date(Date.now() - 31 * 60_000) });
  for (const n of [9, 10, 11, 12]) await assert.rejects(requireWaitingOrder(hex32(n), db), /no espera/, `pedido ${n}`);
  await assert.rejects(db.query('update public.orders set receipt_path = $2 where id = $1', [hex32(11), saved]), /check constraint/); // la ruta de otro pedido
  await db.query('delete from public.orders where id = any($1)', [[8, 9, 10, 11].map(hex32)]);
});
test('tienda: no puede tocar el catálogo ni leer pedidos, y solo ve los productos visibles', async () => {
  await assert.rejects(anon((c) => c.query("update public.products set visible = false")), /permission denied/);
  await assert.rejects(anon((c) => c.query('delete from public.products')), /permission denied/);
  await assert.rejects(anon((c) => c.query('select * from public.orders')), /permission denied/);
  const names = await anon(async (c) => (await c.query('select name from public.products order by name')).rows.map((r) => r.name));
  assert.deepEqual(names, ['Visible']);
  assert.equal((await anon((c) => c.query('select data from public.settings'))).rows.length, 1);
});
test('catálogo: el admin ve todo, edita y no lo puede hacer un usuario común', async () => {
  assert.equal((await admin((c) => c.query('select * from public.products'))).rows.length, 2);
  assert.equal((await admin((c) => c.query("update public.products set name = 'Editado' where id = 'A01'"))).rowCount, 1);
  assert.equal((await user((c) => c.query("update public.products set name = 'Hack' where id = 'A01'"))).rowCount, 0);
  await assert.rejects(user((c) => insert(c, 'products', { id: 'X', code: 'X', name: 'X' })), /row-level security/);
  assert.equal((await user((c) => c.query('select * from public.products'))).rows.length, 1);
});

// ================================================================= alertas (incidents)
test('alertas: la tienda registra una compra fallida pero no puede nacer revisada ni con mensajes kilométricos', async () => {
  await anon((c) => insert(c, 'incidents', { id: 'i2', ...incidente }));
  await assert.rejects(anon((c) => insert(c, 'incidents', { id: 'i3', ...incidente, seen: true })), /row-level security/);
  await assert.rejects(anon((c) => insert(c, 'incidents', { id: 'i4', ...incidente, message: 'x'.repeat(501) })), /check constraint/);
});
test('alertas: sin login no se leen, no se marcan ni se borran; el admin sí, pero sin reescribir el mensaje', async () => {
  await insert(db, 'incidents', { id: 'i1', ...incidente });
  await assert.rejects(anon((c) => c.query('select * from public.incidents')), /permission denied/);
  await assert.rejects(anon((c) => c.query("update public.incidents set seen = true")), /permission denied/);
  assert.equal((await user((c) => c.query('select * from public.incidents'))).rows.length, 0);
  assert.equal((await admin((c) => c.query('select * from public.incidents order by created_at desc limit 50'))).rows.length, 1);
  assert.equal((await admin((c) => c.query("update public.incidents set seen = true, seen_at = 1 where id = 'i1'"))).rowCount, 1);
  await assert.rejects(admin((c) => c.query("update public.incidents set message = 'otra cosa' where id = 'i1'")), /permission denied/);
  assert.equal((await admin((c) => c.query("delete from public.incidents where id = 'i1'"))).rowCount, 1);
});

// ================================================================= reseñas
test('reseñas: el público crea pendientes y lee solo las aprobadas; el admin gestiona', async () => {
  const resena = { id: 'r1', product_id: 'A01', name: 'Ana', rating: 5, text: 'Muy buen perfume, dura todo el día', created_at: 1 };
  await anon((c) => insert(c, 'reviews', { ...resena, approved: false }));
  await assert.rejects(anon((c) => insert(c, 'reviews', { ...resena, id: 'r2', approved: true })), /row-level security/);
  await insert(db, 'reviews', { ...resena, id: 'r3', approved: true });
  await insert(db, 'reviews', { ...resena, id: 'r4', approved: false });
  assert.deepEqual((await anon((c) => c.query('select id from public.reviews'))).rows.map((r) => r.id), ['r3']);
  assert.equal((await admin((c) => c.query('select id from public.reviews'))).rows.length, 2);
  assert.equal((await admin((c) => c.query("update public.reviews set approved = true where id = 'r4'"))).rowCount, 1);
  await assert.rejects(anon((c) => c.query("update public.reviews set approved = true")), /permission denied/);
});

// ================================================================= caja: privada, solo lectura para el admin
test('caja: nadie sin rol de admin lee ventas, gastos, costos ni gift cards; el admin lee pero no escribe directo', async () => {
  await insert(db, 'sales', { id: 'privada', date: '2026-10-04', channel: 'Web', payment_method: 'Efectivo', status: 'pagada', items: [{ code: 'A' }] });
  for (const table of ['sales', 'expenses', 'sales_config', 'erp_imports', 'gift_cards', 'gift_card_redemptions', 'gift_card_payments']) {
    await assert.rejects(anon((c) => c.query(`select * from public.${table}`)), /permission denied/, `anon lee ${table}`);
    assert.equal((await user((c) => c.query(`select * from public.${table}`))).rows.length, 0, `usuario común lee ${table}`);
  }
  assert.equal((await admin((c) => c.query('select * from public.sales'))).rows.length, 1);
  await assert.rejects(admin((c) => insert(c, 'sales', { id: 'x', date: '2026-10-04', channel: 'Web', payment_method: 'Efectivo', status: 'pagada', items: [{ code: 'A' }] })), /permission denied/);
  await assert.rejects(admin((c) => c.query("update public.sales set notes = 'x'")), /permission denied/);
  await assert.rejects(admin((c) => c.query('delete from public.sales')), /permission denied/);
  await assert.rejects(anon((c) => insert(c, 'sales', { id: 'anonymous-sale', date: '2026-10-04', channel: 'Web', payment_method: 'Efectivo', status: 'pagada', items: [{ code: 'A' }] })), /permission denied/);
  await db.query("delete from public.sales where id = 'privada'");
});
test('cuenta de Caja: lee ventas, gastos y costos; no lee nada más ni escribe directo', async () => {
  await insert(db, 'sales', { id: 'para-caja', date: '2026-10-04', channel: 'Web', payment_method: 'Efectivo', status: 'pagada', items: [{ code: 'A' }] });
  for (const table of ['sales', 'expenses', 'sales_config']) await caja((c) => c.query(`select * from public.${table}`)); // no lanza
  assert.equal((await caja((c) => c.query('select * from public.sales'))).rows.length, 1);
  assert.equal((await caja((c) => c.query('select paid_at, paid_amount from public.sales'))).rows.length, 1);
  for (const table of ['erp_imports', 'gift_cards', 'gift_card_redemptions', 'gift_card_payments', 'orders', 'incidents']) {
    const result = await caja((c) => c.query(`select * from public.${table}`)).catch((error) => ({ rows: [], denied: error.message }));
    assert.equal(result.rows.length, 0, `la Caja lee ${table}`);
  }
  await assert.rejects(caja((c) => insert(c, 'sales', { id: 'caja-directo', date: '2026-10-04', channel: 'Web', payment_method: 'Efectivo', status: 'pagada', items: [{ code: 'A' }] })), /permission denied/);
  await assert.rejects(caja((c) => c.query("update public.sales set notes = 'x'")), /permission denied/);
  await assert.rejects(caja((c) => c.query('delete from public.expenses')), /permission denied/);
  // Un usuario común con el rol mal escrito no cuenta como Caja.
  const falso = await as('authenticated', { role: 'authenticated', sub: '00000000-0000-0000-0000-0000000000dd', app_metadata: { aura_role: 'Caja ' } }, (c) => c.query('select * from public.sales'));
  assert.equal(falso.rows.length, 0);
  await db.query("delete from public.sales where id = 'para-caja'");
});
test('tablas internas de WhatsApp y la cola de pedidos: invisibles para el navegador', async () => {
  for (const table of ['order_events', 'whatsapp_alerts', 'whatsapp_payment_checks', 'whatsapp_alert_budget', 'whatsapp_alert_tests', 'worker_cursors']) {
    await assert.rejects(anon((c) => c.query(`select * from public.${table}`)), /permission denied/);
    await assert.rejects(admin((c) => c.query(`select * from public.${table}`)), /permission denied/);
  }
});
test('cola de pedidos: se registra al crear, al cambiar de estado y al fijar el hash de Pagopar', async () => {
  const id = hex32(70);
  await db.query('truncate public.order_events');
  await insert(db, 'orders', { id, ...pedido, order_id: 'AURA-EVENTOS1' });
  await db.query("update public.orders set status = 'confirmado' where id = $1", [id]);
  await db.query("update public.orders set pagopar_hash = 'abcdef123456' where id = $1", [id]);
  await db.query("update public.orders set name = 'Otro nombre' where id = $1", [id]);
  const kinds = (await db.query('select kind, old_status, new_status from public.order_events order by id')).rows;
  assert.deepEqual(kinds.map((k) => k.kind), ['created', 'status', 'pagopar']);
  assert.deepEqual([kinds[1].old_status, kinds[1].new_status], ['pendiente', 'confirmado']);
  await db.query("delete from public.orders where id = $1", [id]);
  await db.query('truncate public.order_events');
});

// ================================================================= caja: transacciones del servidor
test('caja: guarda y lee una venta; otro admin también registra y actualiza', async () => {
  await run('saveSale', { sale: venta });
  assert.equal((await one("select collected from public.sales where id = 's1'")).collected, 70000);
  await run('saveSale', { sale: { ...venta, id: 'second-admin-sale' } });
  const saved = await saleAsClient('second-admin-sale');
  await run('saveSale', { sale: { ...saved, customer: 'Actualizado por otro administrador' } });
  assert.equal((await one("select customer from public.sales where id = 'second-admin-sale'")).customer, 'Actualizado por otro administrador');
  await run('saveExpense', { expense: { ...gasto, id: 'second-admin-expense' } });
  await run('saveCostRecipe', { recipe: erpModel.INITIAL_RECIPE });
  assert.equal((await one("select costs->>'10 ML' as c from public.sales_config where id = 'costs'")).c, '7566');
});
test('caja: valida importes y textos y no guarda ventas inválidas', async () => {
  await assert.rejects(run('saveSale', { sale: { ...venta, id: 'bad-1', collected: -1 } }));
  await assert.rejects(run('saveSale', { sale: { ...venta, id: 'bad-2', notes: 'x'.repeat(2001) } }));
  await assert.rejects(run('saveSale', { sale: { ...venta, id: 'bad id!' } }), /inválida/);
  assert.equal(await count('sales', "id like 'bad%'"), 0);
});
test('caja: una venta pagada otro día guarda la fecha y el monto del pago', async () => {
  await run('saveSale', { sale: { ...venta, id: 'p1', date: '2026-10-20', status: 'pagada', collected: 70000, paidAt: '2026-11-02', paidAmount: 50000 } });
  const row = await one("select paid_at::text as paid_at, paid_amount from public.sales where id = 'p1'");
  assert.deepEqual([row.paid_at, row.paid_amount], ['2026-11-02', 50000]);
  const leida = await saleAsClient('p1');
  assert.deepEqual([leida.paidAt, leida.paidAmount], ['2026-11-02', 50000]);
  await run('saveSale', { sale: { ...venta, id: 'p2' } });
  assert.deepEqual(Object.values(await one("select paid_at, paid_amount from public.sales where id = 'p2'")), [null, 0]);
});
test('caja: la base rechaza pagos incoherentes', async () => {
  const fila = { date: '2026-10-20', channel: 'Web', payment_method: 'Efectivo', status: 'pagada', items: [{ code: 'A' }], collected: 70000 };
  await assert.rejects(insert(db, 'sales', { id: 'bad-p1', ...fila, paid_at: '2026-11-02', paid_amount: 0 }), /sales_paid_check/, 'fecha sin monto');
  await assert.rejects(insert(db, 'sales', { id: 'bad-p2', ...fila, paid_amount: 1000 }), /sales_paid_check/, 'monto sin fecha');
  await assert.rejects(insert(db, 'sales', { id: 'bad-p3', ...fila, paid_at: '2026-11-02', paid_amount: 80000 }), /sales_paid_check/, 'pago mayor a lo cobrado');
  await assert.rejects(insert(db, 'sales', { id: 'bad-p4', ...fila, status: 'pendiente', paid_at: '2026-11-02', paid_amount: 1000 }), /sales_paid_check/, 'pendiente con pago');
  await assert.rejects(insert(db, 'sales', { id: 'bad-p5', ...fila, paid_at: '2026-10-19', paid_amount: 1000 }), /sales_paid_check/, 'pago antes de la venta');
  assert.equal(await count('sales', "id like 'bad-p%'"), 0);
});
test('caja: evita sobrescribir una edición más reciente', async () => {
  const original = await saleAsClient('s1');
  await run('saveSale', { sale: { ...original, customer: 'Editado' } });
  await assert.rejects(run('saveSale', { sale: { ...original, customer: 'Edición vieja' } }), /otra ventana/);
  assert.equal((await one("select customer from public.sales where id = 's1'")).customer, 'Editado');
  const expense = await one("select to_jsonb(e) as j from public.expenses e where id = 'e1'").catch(() => undefined);
  assert.equal(expense, undefined);
  await run('saveExpense', { expense: gasto });
  const guardado = (await one("select to_jsonb(e) as j from public.expenses e where id = 'e1'")).j;
  const edit = { id: 'e1', date: guardado.date, type: guardado.type, category: guardado.category, description: guardado.description, payee: guardado.payee, amount: guardado.amount, paymentMethod: guardado.payment_method, status: guardado.status, notes: guardado.notes, updatedAt: guardado.updated_at };
  await run('saveExpense', { expense: { ...edit, notes: 'primera edición' } });
  await assert.rejects(run('saveExpense', { expense: { ...edit, notes: 'edición vieja' } }), /otra ventana/);
});
test('caja: una venta no se borra y conserva su fecha de creación', async () => {
  const before = (await one("select created_at from public.sales where id = 's1'")).created_at;
  await run('saveSale', { sale: { ...(await saleAsClient('s1')), notes: 'cambio' } });
  assert.deepEqual((await one("select created_at from public.sales where id = 's1'")).created_at, before);
  await assert.rejects(admin((c) => c.query("delete from public.sales where id = 's1'")), /permission denied/);
});
test('caja: rechaza cambios del costo histórico y parámetros obsoletos', async () => {
  const original = await saleAsClient('s1');
  await assert.rejects(run('saveSale', { sale: { ...original, items: original.items.map((i) => ({ ...i, unitCost: 1 })) } }), /histórico/);
  const historicalCost = original.items[0].unitCost;
  await run('saveSale', { sale: { ...original, customer: 'Cliente corregido', items: original.items.map((i) => ({ ...i, quantity: 2 })), collected: 140000 } });
  assert.equal((await one("select items->0->>'unitCost' as c from public.sales where id = 's1'")).c, String(historicalCost));
  await assert.rejects(run('saveSale', { sale: { ...venta, id: 'bad-new-cost', items: venta.items.map((i) => ({ ...i, unitCost: 1 })) } }), /parametrizado/);
  assert.equal(await count('sales', "id = 'bad-new-cost'"), 0);
});

test('caja: una presentación nueva (100 ML) guarda su costo, se vende con él y al quitarla las ventas viejas siguen editables', async () => {
  const recipe = { ...erpModel.INITIAL_RECIPE, packaging: { ...erpModel.INITIAL_RECIPE.packaging, '100 ML': { bottle: 9000, box: 2500, label: 500, largeLabel: 900, other: 100 } }, prices: { '100 ML': 200000 } };
  await run('saveCostRecipe', { recipe });
  const costs = (await one("select costs from public.sales_config where id = 'costs'")).costs;
  assert.equal(costs['100 ML'], 31660); assert.equal(costs['30 ML'], 14898);
  const grande = { ...venta, id: 'big-100', items: [{ ...venta.items[0], size: '100 ML', unitCost: 31660, unitPrice: 200000 }], collected: 200000 };
  await run('saveSale', { sale: grande });
  await assert.rejects(run('saveSale', { sale: { ...grande, id: 'big-wrong-cost', items: [{ ...grande.items[0], unitCost: 17398 }] } }), /parametrizado/);
  // Se quita la presentación: lo vendido conserva su costo y se puede seguir corrigiendo; una venta nueva con ella se rechaza.
  await run('saveCostRecipe', { recipe: erpModel.INITIAL_RECIPE });
  assert.equal((await one("select costs ? '100 ML' as tiene from public.sales_config where id = 'costs'")).tiene, false);
  await run('saveSale', { sale: { ...(await saleAsClient('big-100')), customer: 'Corregida sin la presentación' } });
  assert.equal((await one("select items->0->>'unitCost' as c from public.sales where id = 'big-100'")).c, '31660');
  await assert.rejects(run('saveSale', { sale: { ...grande, id: 'big-new' } }), /ya no está disponible/);
  assert.equal(await count('sales', "id in ('big-wrong-cost','big-new')"), 0);
});
test('caja: la receta no puede quitar las presentaciones de la tienda ni traer nombres o precios inválidos', async () => {
  const base = erpModel.INITIAL_RECIPE;
  const { '30 ML': _quitada, ...sin30 } = base.packaging;
  await assert.rejects(run('saveCostRecipe', { recipe: { ...base, packaging: sin30 } }), /no se pueden quitar/);
  await assert.rejects(run('saveCostRecipe', { recipe: { ...base, packaging: { ...base.packaging, grande: base.packaging['50 ML'] } } }), /nombre inválido/);
  await assert.rejects(run('saveCostRecipe', { recipe: { ...base, prices: { '30 ML': -1 } } }), /precios/);
  assert.equal((await one("select costs->>'30 ML' as c from public.sales_config where id = 'costs'")).c, '14898');
});

test('bolsas aparte: la migración saca la bolsa de cada presentación, la deja una vez y no toca las ventas viejas', () => {
  const { costs, recipe } = migrated.config;
  assert.deepEqual(costs, { '10 ML': 7266, '30 ML': 14798, '50 ML': 20987, '100 ML': 30817, TESTER: 2500 });
  assert.equal(recipe.bagCost, 1300); assert.equal(erpModel.validateRecipe(recipe), null);
  for (const size of Object.keys(costs)) { assert.equal(erpModel.recipeCost(recipe, size).total, costs[size], size); assert.equal(recipe.packaging[size].bag, 0, 'el panel anterior suma lo mismo'); }
  assert.deepEqual(recipe.prices, { '100 ML': 120000, TESTER: 6000 }); assert.equal(recipe.packaging['30 ML'].bottle, 6300);
  assert.equal(migrated.sale.bags, null); assert.equal(migrated.sale.bag_cost, null); assert.equal(migrated.sale.items[0].unitCost, 15998);
});
test('bolsas: la venta guarda cuántas lleva y su costo del día; cambiar Costos no la toca', async () => {
  await run('saveSale', { sale: { ...venta, id: 'bolsa-1', bags: 2 } });
  const guardada = async (id) => { const r = await one('select bags, bag_cost from public.sales where id = $1', [id]); return [r.bags, r.bag_cost === null ? null : Number(r.bag_cost)]; };
  assert.deepEqual(await guardada('bolsa-1'), [2, 1300]);
  await run('saveCostRecipe', { recipe: { ...erpModel.INITIAL_RECIPE, bagCost: 1500 } });
  await assert.rejects(run('saveSale', { sale: { ...venta, id: 'bolsa-2' } }), /parametrizado cambió/);
  await run('saveSale', { sale: { ...venta, id: 'bolsa-3', bags: undefined, bagCost: undefined } });
  assert.deepEqual(await guardada('bolsa-3'), [1, 1500], 'un panel viejo no manda bolsas: cuenta una, al costo de hoy');
  await run('saveSale', { sale: { ...(await saleAsClient('bolsa-1')), bags: 3 } });
  assert.deepEqual(await guardada('bolsa-1'), [3, 1300]);
  await db.query("update public.sales set bags = null, bag_cost = null where id = 'bolsa-3'");
  await run('saveSale', { sale: { ...(await saleAsClient('bolsa-3')), customer: 'De antes', bags: 1, bagCost: 1500 } });
  assert.deepEqual(await guardada('bolsa-3'), [null, null], 'a una venta de antes no se le cobra la bolsa dos veces');
  await assert.rejects(db.query("update public.sales set bags = 1 where id = 'bolsa-3'"), /sales_bags_with_cost_check/);
  await assert.rejects(run('saveSale', { sale: { ...venta, id: 'bolsa-4', bags: 1.5, bagCost: 1500 } }), /Revisá las bolsas/);
  await run('saveCostRecipe', { recipe: erpModel.INITIAL_RECIPE });
  await db.query("delete from public.sales where id like 'bolsa-%'");
});

// ================================================================= cuentas del panel
// ================================================================= stock
const conteo = { id: 'STOCK-1', code: 'A01', kind: 'conteo', ml: 1000, notes: '' };
test('stock: administradoras y Caja leen, nadie escribe directo y sin login no se ve', async () => {
  await run('saveStockMoves', { moves: [{ ...conteo, id: 'STOCK-rls' }] });
  for (const rol of [admin, caja]) {
    assert.equal(Number((await rol((c) => c.query("select ml from public.stock_moves where id = 'STOCK-rls'"))).rows[0].ml), 1000);
    await assert.rejects(rol((c) => insert(c, 'stock_moves', { ...conteo, id: 'X' })), /permission denied/);
    await assert.rejects(rol((c) => c.query('update public.stock_moves set ml = 1')), /permission denied/);
    await assert.rejects(rol((c) => c.query('delete from public.stock_moves')), /permission denied/);
  }
  assert.equal((await user((c) => c.query('select * from public.stock_moves'))).rows.length, 0);
  await assert.rejects(anon((c) => c.query('select * from public.stock_moves')), /permission denied/);
});
test('stock: el servidor corrige y borra movimientos, pero no les cambia el código ni la fecha', async () => {
  const server = (sql) => as('aura_server', {}, (c) => c.query(sql));
  assert.equal((await server("insert into public.stock_moves (id, code, kind, ml) values ('S', 'A01', 'entrada', 5)")).rowCount, 1);
  assert.ok((await server("update public.stock_moves set ml = 1, kind = 'salida', notes = 'x'")).rowCount > 0);
  assert.ok((await server('delete from public.stock_moves')).rowCount > 0);
  await assert.rejects(server("update public.stock_moves set code = 'H01'"), /permission denied/);
  await assert.rejects(server('update public.stock_moves set created_at = now()'), /permission denied/);
});
test('stock: repetir el envío no duplica, normaliza el código y la hora la pone la base', async () => {
  const entrada = { id: 'STOCK-e1', code: ' a01 ', kind: 'entrada', ml: 500, notes: ' preparé ', createdAt: '2020-01-01T00:00:00Z' };
  assert.equal((await run('saveStockMoves', { moves: [entrada] })).created, 1);
  assert.equal((await run('saveStockMoves', { moves: [entrada] })).created, 0);
  const row = await one("select code, notes, created_at > now() - interval '1 minute' as reciente from public.stock_moves where id = 'STOCK-e1'");
  assert.deepEqual({ ...row }, { code: 'A01', notes: 'preparé', reciente: true });
});
test('stock: reintentar con otros datos avisa en vez de perder el cambio en silencio', async () => {
  const entrada = { id: 'STOCK-r1', code: 'A01', kind: 'entrada', ml: 500, notes: '' };
  await run('saveStockMoves', { moves: [entrada] });
  for (const cambio of [{ ml: 600 }, { kind: 'salida' }, { code: 'H01' }, { notes: 'otra' }]) {
    await assert.rejects(run('saveStockMoves', { moves: [{ ...entrada, ...cambio }] }), /ya se guardó con otros datos/);
  }
  assert.equal(Number((await one("select ml from public.stock_moves where id = 'STOCK-r1'")).ml), 500);
  await assert.rejects(run('saveStockMoves', { moves: [{ ...conteo, id: 'z1' }, { ...conteo, id: 'z1', code: 'H01' }] }), /repetido/);
});
test('stock: el conteo vale desde que se anotó cada código, así una venta cargada mientras se contaba descuenta', async () => {
  await run('saveStockMoves', { moves: [{ ...conteo, id: 'STOCK-edad', ageMs: 35 * 60000 }, { ...conteo, id: 'STOCK-edad-entrada', code: 'H01', kind: 'entrada', ageMs: 35 * 60000 }] });
  const minutes = async (id) => Number((await one(`select round(extract(epoch from now() - created_at) / 60) as m from public.stock_moves where id = '${id}'`)).m);
  assert.equal(await minutes('STOCK-edad'), 35);
  assert.equal(await minutes('STOCK-edad-entrada'), 0, 'solo el conteo se fecha hacia atrás');
});
test('stock: rechaza códigos desconocidos, repetidos y cantidades inválidas sin guardar nada', async () => {
  const before = await count('stock_moves');
  await assert.rejects(run('saveStockMoves', { moves: [{ ...conteo, id: 'q1' }, { ...conteo, id: 'q2', code: 'NOEXISTE' }] }), /No encontramos NOEXISTE/);
  await assert.rejects(run('saveStockMoves', { moves: [{ ...conteo, id: 'q1' }, { ...conteo, id: 'q2', code: 'a01' }] }), /repetido/);
  await assert.rejects(run('saveStockMoves', { moves: [{ ...conteo, id: 'q1', ml: -5 }] }), /mililitros/);
  await assert.rejects(run('saveStockMoves', { moves: [] }), /entre 1 y/);
  await assert.rejects(run('saveStockMoves', { moves: 'x' }), /entre 1 y/);
  assert.equal(await count('stock_moves'), before);
});
test('stock: los mililitros con decimales se guardan y se leen iguales, y reintentar no duplica', async () => {
  const { stockMoveFromRow } = loadTs('src/lib/supabaseMap.ts');
  const decimal = { ...conteo, id: 'STOCK-dec', ml: 310.7 };
  assert.equal((await run('saveStockMoves', { moves: [decimal, { ...conteo, id: 'STOCK-dec2', code: 'H01', ml: 42.45 }] })).created, 2);
  assert.equal((await run('saveStockMoves', { moves: [decimal] })).created, 0);
  const read = async (id) => stockMoveFromRow((await db.query('select to_jsonb(m) as j from public.stock_moves m where id = $1', [id])).rows[0].j).ml;
  assert.equal(await read('STOCK-dec'), 310.7); assert.equal(await read('STOCK-dec2'), 42.45);
  await assert.rejects(run('saveStockMoves', { moves: [{ ...decimal, ml: 310.8 }] }), /ya se guardó con otros datos/);
  await assert.rejects(run('saveStockMoves', { moves: [{ ...decimal, id: 'STOCK-dec3', ml: 310.777 }] }), /mililitros/);
});
test('stock: con las filas reales, vender descuenta y anular devuelve', async () => {
  const stock = loadTs('src/lib/stock.ts'); const { stockMoveFromRow } = loadTs('src/lib/supabaseMap.ts'); const { paraguayDate } = loadTs('src/lib/sales.ts');
  await run('saveStockMoves', { moves: [{ ...conteo, id: 'STOCK-h', code: 'H01', ml: 200 }] });
  await run('saveSale', { sale: { ...venta, id: 'stock-venta', date: paraguayDate(), items: [{ ...venta.items[0], code: 'H01', quantity: 2 }], collected: 140000 } });
  const level = async () => {
    const moves = (await db.query('select to_jsonb(m) as j from public.stock_moves m')).rows.map((r) => stockMoveFromRow(r.j));
    const sales = (await db.query('select to_jsonb(s) as j from public.sales s')).rows.map((r) => saleFromRow(r.j));
    return stock.stockRows({ products: [{ code: 'H01', name: 'Oculto' }], moves, sales, costPerMl: 100 }).find((r) => r.code === 'H01');
  };
  assert.equal((await level()).ml, 140); assert.equal((await level()).value, 14000);
  await run('saveSale', { sale: { ...(await saleAsClient('stock-venta')), status: 'anulada' } });
  assert.equal((await level()).ml, 200);
});


// ----------------------------------------------------------------- botellas y bolsas
const envase = (code, kind, ml, id = `STOCK-${code}-${kind}-${ml}`) => ({ id, code, kind, ml, notes: '' });
/** Lo que quedaría de una botella o bolsa según lo guardado en la base. */
const unidades = async (code) => {
  const stock = loadTs('src/lib/stock.ts'); const { stockMoveFromRow } = loadTs('src/lib/supabaseMap.ts');
  const moves = (await db.query('select to_jsonb(m) as j from public.stock_moves m')).rows.map((r) => stockMoveFromRow(r.j));
  return stock.levelOf(code, moves, (await db.query('select to_jsonb(s) as j from public.sales s')).rows.map((r) => saleFromRow(r.j)));
};
test('envases: se cargan solo los de las presentaciones de Costos y en unidades enteras', async () => {
  assert.equal((await run('saveStockMoves', { moves: [envase('BOTELLA-30', 'conteo', 10), envase(' bolsa ', 'conteo', 6, 'STOCK-bolsa')] })).created, 2);
  assert.equal((await one("select code from public.stock_moves where id = 'STOCK-bolsa'")).code, 'BOLSA');
  await assert.rejects(run('saveStockMoves', { moves: [envase('BOLSA-30', 'conteo', 6)] }), /van aparte/);
  await assert.rejects(run('saveStockMoves', { moves: [envase('BOTELLA-77', 'conteo', 10)] }), /No encontramos Botella de 77 ml/);
  await assert.rejects(run('saveStockMoves', { moves: [envase('BOTELLA-0', 'conteo', 10)] }), /No encontramos BOTELLA-0/);
  await assert.rejects(run('saveStockMoves', { moves: [envase('BOTELLA-30', 'entrada', 1.5, 'STOCK-medio')] }), /unidades enteras/);
});
test('envases: vender descuenta, editar y anular devuelven, y quedarse sin bolsas no frena la venta', async () => {
  const { paraguayDate } = loadTs('src/lib/sales.ts');
  await run('saveStockMoves', { moves: [envase('A01', 'entrada', 5000, 'STOCK-a01-envases')] });
  const fila = { ...venta, id: 'env-venta', date: paraguayDate(), items: [{ ...venta.items[0], quantity: 7 }], bags: 8, collected: 490000 };
  await run('saveSale', { sale: fila });
  assert.equal(await unidades('BOTELLA-30'), 3); assert.equal(await unidades('BOLSA'), -2);
  await run('saveSale', { sale: { ...(await saleAsClient('env-venta')), items: [{ ...venta.items[0], quantity: 2, lineId: 'legacy_0' }], bags: 1, collected: 140000 } });
  assert.equal(await unidades('BOTELLA-30'), 8); assert.equal(await unidades('BOLSA'), 5);
  await run('saveSale', { sale: { ...(await saleAsClient('env-venta')), status: 'anulada' } });
  assert.equal(await unidades('BOTELLA-30'), 10); assert.equal(await unidades('BOLSA'), 6);
});
test('envases: se corrigen y se borran como cualquier movimiento, y queda la copia', async () => {
  const was = { kind: 'conteo', ml: 10, notes: '' }; const id = 'STOCK-BOTELLA-30-conteo-10';
  const actor = (name, input) => transaction((client) => ops[name](client, input, 'ana'));
  await assert.rejects(actor('editStockMove', { id, was, kind: 'conteo', ml: 9.5, notes: '' }), /unidades enteras/);
  await actor('editStockMove', { id, was, kind: 'conteo', ml: 12, notes: '' });
  assert.equal(await unidades('BOTELLA-30'), 12);
  await actor('deleteStockMove', { id, was: { ...was, ml: 12 } });
  assert.equal(await unidades('BOTELLA-30'), null);
  assert.equal(await count('erp_history', 'record_id = $1', [id]), 2);
});
test('envases: cargarlos antes que los perfumes no bloquea las ventas ni deja la tienda sin stock', async () => {
  const { paraguayDate } = loadTs('src/lib/sales.ts'); const { stockByCode } = loadTs('src/lib/server/stockLevels.ts');
  await assert.rejects(transaction(async (client) => {
    await client.query('delete from public.stock_moves');
    await ops.saveStockMoves(client, { moves: [envase('BOTELLA-30', 'conteo', 1, 'STOCK-solo-envase')] });
    await ops.saveSale(client, { sale: { ...venta, id: 'env-sin-perfumes', date: paraguayDate() } });
    assert.equal(await stockByCode(client), null);
    throw new Error('deshacer la prueba');
  }), /deshacer la prueba/);
});

// ----------------------------------------------------------------- vender sin stock
const hoy = () => loadTs('src/lib/sales.ts').paraguayDate();
/** Venta de Caja de hoy: `quantity` frascos de 30 ml de un código. */
const ventaDe = (id, code, quantity = 1, fields = {}) => ({ ...venta, id, date: hoy(), items: [{ ...venta.items[0], code, quantity }], collected: 70000 * quantity, ...fields });
const cargar = (code, kind, ml) => run('saveStockMoves', { moves: [{ id: `STOCK-${code}-${kind}-${ml}`.replace('.', '_'), code, kind, ml, notes: '' }] });
const existe = (id) => count('sales', 'id = $1', [id]);
test('sin stock: Caja no guarda la venta si el código está en cero, no alcanza o nunca se cargó', async () => {
  await db.query("insert into public.products (id, code, name) select c, c, c from unnest(array['S01','S02','S03','S04','S05','S06','S07','S08']) c");
  await cargar('S01', 'conteo', 0); await cargar('S02', 'conteo', 29.9);
  await assert.rejects(run('saveSale', { sale: ventaDe('ss-1', 'S01') }), /S01 no tiene stock\./);
  await assert.rejects(run('saveSale', { sale: ventaDe('ss-2', 'S02') }), /S02 no alcanza: quedan 29,9 ml y la venta lleva 30 ml/);
  await assert.rejects(run('saveSale', { sale: ventaDe('ss-3', 's03 ') }), /S03 no tiene stock cargado/);
  assert.equal(await existe('ss-1') + await existe('ss-2') + await existe('ss-3'), 0);
  await cargar('S02', 'entrada', 0.1);
  await run('saveSale', { sale: ventaDe('ss-2', 'S02') });
  assert.equal(await existe('ss-2'), 1, 'justo lo que queda se vende');
});
test('sin stock: dos cuentas venden a la vez el último frasco y pasa una sola', async () => {
  await cargar('S04', 'conteo', 30);
  const results = await Promise.allSettled(['a', 'b', 'c'].map((n) => run('saveSale', { sale: ventaDe(`ss-ultimo-${n}`, 'S04') })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  for (const r of results.filter((x) => x.status === 'rejected')) assert.match(r.reason.message, /S04 no tiene stock/);
  assert.equal(await count('sales', "id like 'ss-ultimo-%'"), 1);
});
test('sin stock: vale el conteo corregido aunque esté a un milisegundo del anterior', async () => {
  await db.query("insert into public.stock_moves (id, code, kind, ml, created_at) values ('S05-mal', 'S05', 'conteo', 2300, '2026-10-01T13:52:49.123456Z'), ('S05-bien', 'S05', 'conteo', 230, '2026-10-01T13:52:49.124456Z')");
  await assert.rejects(run('saveSale', { sale: ventaDe('ss-5', 'S05', 10) }), /quedan 230 ml y la venta lleva 300 ml/);
});
test('sin stock: una venta guardada se puede editar, no puede llevar más de lo que hay y anularla libera los ml', async () => {
  await cargar('S06', 'conteo', 60);
  await run('saveSale', { sale: ventaDe('ss-6', 'S06', 2) });
  await run('saveSale', { sale: { ...(await saleAsClient('ss-6')), customer: 'Otro nombre' } });
  const saved = await saleAsClient('ss-6');
  await assert.rejects(run('saveSale', { sale: { ...saved, items: [{ ...saved.items[0], quantity: 3 }], collected: 210000 } }), /S06 no alcanza: quedan 60 ml y la venta lleva 90 ml/);
  assert.equal((await saleAsClient('ss-6')).items[0].quantity, 2);
  await assert.rejects(run('saveSale', { sale: ventaDe('ss-6b', 'S06') }), /S06 no tiene stock/);
  await run('saveSale', { sale: { ...(await saleAsClient('ss-6')), status: 'anulada' } });
  await run('saveSale', { sale: ventaDe('ss-6b', 'S06') });
  await assert.rejects(run('saveSale', { sale: { ...(await saleAsClient('ss-6')), status: 'pagada' } }), /S06 no alcanza: quedan 30 ml/);
  assert.equal((await saleAsClient('ss-6')).status, 'anulada');
});
test('sin stock: el tester, las ventas anteriores al conteo y el historial importado no se bloquean', async () => {
  await run('saveSale', { sale: ventaDe('ss-tester', 'S01', 1, { items: [{ ...venta.items[0], code: 'S01', size: 'TESTER', unitPrice: 6000, unitCost: 2500 }], collected: 6000 }) });
  await run('saveSale', { sale: ventaDe('ss-vieja', 'S01', 1, { date: '2026-10-04' }) });
  await run('importLedger', { rows: [{ key: 'sheet_aura_stock_1_1_sale', kind: 'sale', record: { ...ventaDe('sheet_aura_stock_1_1_sale', 'S01'), date: '2026-10-04' }, errors: [] }] });
  assert.equal(await existe('ss-tester') + await existe('ss-vieja') + await existe('sheet_aura_stock_1_1_sale'), 3);
});
test('sin stock: un pedido web no se confirma hasta cargar lo que falta, y queda pendiente sin cambios', async () => {
  await insert(db, 'orders', { id: 'webss', ...pedido, order_id: 'AURA-SINSTOCK', items: [{ ...pedido.items[0], code: 'S07' }] });
  await cargar('S07', 'conteo', 20);
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'webss', paymentFields: { paidAt: Date.now() } }), /S07 no alcanza: quedan 20 ml y la venta lleva 50 ml/);
  const order = await one("select status, paid_at from public.orders where id = 'webss'");
  assert.equal(order.status, 'pendiente'); assert.equal(order.paid_at, null); assert.equal(await existe('web_webss'), 0);
  await cargar('S07', 'entrada', 30);
  await run('confirmOrderAndRecordSale', { orderId: 'webss', paymentFields: { paidAt: Date.now() } });
  assert.equal(await existe('web_webss'), 1);
  // Cancelado, vendido a otra persona y vuelto a abrir: ya no hay para ese pedido.
  await run('cancelOrderAndSale', { orderId: 'webss' });
  await run('saveSale', { sale: ventaDe('ss-7', 'S07') });
  await db.query("update public.orders set status = 'pendiente' where id = 'webss'");
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'webss' }), /S07 no alcanza: quedan 20 ml/);
  assert.equal((await one("select status from public.sales where id = 'web_webss'")).status, 'anulada');
});
test('sin stock: volver a confirmar un pedido de antes del conteo pide stock, descuenta y queda con la fecha de hoy', async () => {
  await db.query("insert into public.products (id, code, name) values ('S09', 'S09', 'S09')");
  await insert(db, 'orders', { id: 'webvieja', ...pedido, order_id: 'AURA-REABIERTO', items: [{ ...pedido.items[0], code: 'S09' }] });
  await cargar('S09', 'conteo', 50);
  await run('confirmOrderAndRecordSale', { orderId: 'webvieja', paymentFields: { paidAt: Date.now() } });
  await db.query("update public.sales set date = current_date - 5, created_at = now() - interval '5 days' where id = 'web_webvieja'");
  await run('cancelOrderAndSale', { orderId: 'webvieja' });
  await cargar('S09', 'conteo', 0);
  await db.query("update public.orders set status = 'pendiente' where id = 'webvieja'");
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'webvieja' }), /S09 no tiene stock/);
  assert.equal((await one("select status from public.sales where id = 'web_webvieja'")).status, 'anulada');
  await cargar('S09', 'entrada', 50);
  await run('confirmOrderAndRecordSale', { orderId: 'webvieja' });
  const sale = await one("select status, date, created_at > now() - interval '1 minute' as reciente from public.sales where id = 'web_webvieja'");
  assert.equal(sale.status, 'pagada'); assert.equal(sale.date, hoy()); assert.equal(sale.reciente, true);
  const { stockByCode } = loadTs('src/lib/server/stockLevels.ts');
  assert.equal((await transaction((client) => stockByCode(client))).S09, 0);
});
test('sin stock: reactivar en Caja una venta anulada antes del conteo del día pide stock y descuenta', async () => {
  await db.query("insert into public.products (id, code, name) values ('S10', 'S10', 'S10')");
  await cargar('S10', 'conteo', 30);
  await run('saveSale', { sale: ventaDe('ss-10', 'S10') });
  await run('saveSale', { sale: { ...(await saleAsClient('ss-10')), status: 'anulada' } });
  await cargar('S10', 'conteo', 0);
  await assert.rejects(run('saveSale', { sale: { ...(await saleAsClient('ss-10')), status: 'pagada' } }), /S10 no tiene stock/);
  await cargar('S10', 'entrada', 30);
  await run('saveSale', { sale: { ...(await saleAsClient('ss-10')), status: 'pagada' } });
  const { stockByCode } = loadTs('src/lib/server/stockLevels.ts');
  assert.equal((await transaction((client) => stockByCode(client))).S10, 0);
});
test('sin stock: la tienda recibe lo que queda de cada código, igual que el panel', async () => {
  const { stockByCode } = loadTs('src/lib/server/stockLevels.ts');
  const levels = await transaction((client) => stockByCode(client));
  assert.equal(levels.S01, 0); assert.equal(levels.S02, 0); assert.equal(levels.S04, 0); assert.equal(levels.S05, 230); assert.equal(levels.S06, 30); assert.equal(levels.S07, 20);
  assert.equal('S03' in levels, false, 'sin cargar no figura');
});

test('sesiones: aura_revoke_sessions cierra solo las sesiones de la cuenta y únicamente la ejecuta el usuario del servidor', async () => {
  const a = '00000000-0000-0000-0000-0000000000a1';
  const b = '00000000-0000-0000-0000-0000000000b1';
  await db.query('delete from auth.sessions');
  await db.query('insert into auth.sessions (user_id) values ($1), ($1), ($2)', [a, b]);
  // Sin `as()`: ese ayudante deshace la transacción y acá hay que ver el borrado confirmado.
  const server = await db.connect();
  let result;
  try {
    await server.query('set role aura_server');
    result = await server.query('select public.aura_revoke_sessions($1::uuid) as n', [a]);
  } finally {
    await server.query('reset role');
    server.release();
  }
  assert.equal(result.rows[0].n, 2);
  assert.equal(Number((await one('select count(*)::int as n from auth.sessions where user_id = $1', [a])).n), 0);
  assert.equal(Number((await one('select count(*)::int as n from auth.sessions where user_id = $1', [b])).n), 1);
  for (const quien of [anon, admin, (fn) => as('service_role', { role: 'service_role' }, fn)]) {
    await assert.rejects(quien((c) => c.query('select public.aura_revoke_sessions($1::uuid)', [b])), /permission denied/);
  }
  assert.equal(Number((await one('select count(*)::int as n from auth.sessions where user_id = $1', [b])).n), 1);
});

// ================================================================= pedidos web → ventas
test('pedidos: confirma y crea una única venta incluso con solicitudes simultáneas', async () => {
  await insert(db, 'orders', { id: 'web1', ...pedido });
  await Promise.all([run('confirmOrderAndRecordSale', { orderId: 'web1' }), run('confirmOrderAndRecordSale', { orderId: 'web1' })]);
  assert.equal((await one("select status from public.orders where id = 'web1'")).status, 'confirmado');
  const sale = await one("select * from public.sales where id = 'web_web1'");
  assert.equal(sale.source_order_code, pedido.order_id);
  assert.equal(sale.collected, pedido.total);
  assert.equal(await count('sales', "source_order_id = 'web1'"), 1);
  assert.equal(await run('confirmOrderAndRecordSale', { orderId: 'web1', requireConfirmed: true }), false);
});
test('pedidos: cancelar anula la venta y conserva el registro', async () => {
  await run('cancelOrderAndSale', { orderId: 'web1' });
  assert.equal((await one("select status from public.orders where id = 'web1'")).status, 'cancelado');
  assert.equal((await one("select status from public.sales where id = 'web_web1'")).status, 'anulada');
});
test('pedidos: reabrir y confirmar recupera la misma venta con sus costos históricos', async () => {
  const before = await one("select * from public.sales where id = 'web_web1'");
  await db.query("update public.orders set status = 'pendiente' where id = 'web1'");
  await run('confirmOrderAndRecordSale', { orderId: 'web1' });
  const after = await one("select * from public.sales where id = 'web_web1'");
  assert.equal(after.status, 'pagada');
  assert.deepEqual(after.items, before.items);
  assert.ok(after.created_at >= before.created_at, 'vuelve a salir del stock desde ahora');
});
test('pedidos: el importador no registra pendientes y confirmar guarda solo los datos de cobro permitidos', async () => {
  await insert(db, 'orders', { id: 'pending1', ...pedido, order_id: 'AURA-PEND01' });
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'pending1', requireConfirmed: true }), /confirmado/);
  await insert(db, 'orders', { id: 'card1', ...pedido, order_id: 'AURA-CARD01' });
  await run('confirmOrderAndRecordSale', { orderId: 'card1', paymentFields: { status: 'confirmado', paidAt: 1700000000000, name: 'NO DEBE CAMBIAR' } });
  const order = await one("select * from public.orders where id = 'card1'");
  assert.equal(order.status, 'confirmado');
  assert.equal(order.paid_at, 1700000000000);
  assert.equal(order.name, pedido.name);
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'card1', paymentFields: { status: 'cancelado' } }), /Estado inválido/);
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'no-existe' }), /ya no existe/);
});

// ================================================================= importación del historial
const filas = () => [
  { key: 'sheet_aura_history_1_2_sale', kind: 'sale', record: { ...venta, id: 'sheet_aura_history_1_2_sale' }, errors: [] },
  { key: 'sheet_aura_history_2_3_0', kind: 'expense', record: { ...gasto, id: 'sheet_aura_history_2_3_0' }, errors: [] },
];
test('importación: crea por origen, evita duplicados simultáneos y no pisa lo editado', async () => {
  const results = await Promise.all([run('importLedger', { rows: filas() }), run('importLedger', { rows: filas() })]);
  assert.equal(results.reduce((n, r) => n + r.created, 0), 2);
  assert.equal(results.reduce((n, r) => n + r.skipped, 0), 2);
  await db.query("update public.sales set customer = 'Corregido en ERP' where id = 'sheet_aura_history_1_2_sale'");
  const again = await run('importLedger', { rows: filas() });
  assert.equal(again.created, 0);
  assert.equal((await one("select customer from public.sales where id = 'sheet_aura_history_1_2_sale'")).customer, 'Corregido en ERP');
});
test('importación: rechaza filas pendientes y duplicadas antes de escribir', async () => {
  const row = { key: 'sheet_aura_history_1_4_sale', kind: 'sale', record: { ...venta, id: 'sheet_aura_history_1_4_sale' }, errors: [] };
  await assert.rejects(run('importLedger', { rows: [{ ...row, errors: ['Falta fecha'] }] }), /sin resolver/);
  await assert.rejects(run('importLedger', { rows: [row, row] }), /repetidas/);
  assert.equal(await count('sales', `id = '${row.key}'`), 0);
});
test('importación: reanuda una importación interrumpida sin duplicar lo ya cargado', async () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ key: `sheet_aura_resume_1_${i + 1}_sale`, kind: 'sale', record: { ...venta, id: `sheet_aura_resume_1_${i + 1}_sale` }, errors: [] }));
  await run('importLedger', { rows: rows.slice(0, 20) });
  const result = await run('importLedger', { rows });
  assert.equal(result.created, 5);
  assert.equal(result.skipped, 20);
});

// ================================================================= borrar y corregir
const ANA = '00000000-0000-0000-0000-0000000000aa';
const borrar = (name, input) => transaction((client) => ops[name](client, input, ANA));
const copia = (id) => one('select entity, action, before, changed_by from public.erp_history where record_id = $1 order by id desc limit 1', [id]);
const gastoAsClient = async (id) => loadTs('src/lib/supabaseMap.ts').expenseFromRow((await one('select to_jsonb(e) as j from public.expenses e where id = $1', [id])).j);
const movimiento = async (id) => { const { stockMoveFromRow } = loadTs('src/lib/supabaseMap.ts'); return stockMoveFromRow((await one('select to_jsonb(m) as j from public.stock_moves m where id = $1', [id])).j); };

test('borrar: un gasto mal cargado sale de la caja y queda una copia con quién lo borró', async () => {
  await run('saveExpense', { expense: { ...gasto, id: 'mal-cargado', amount: 999000 } });
  const guardado = await gastoAsClient('mal-cargado');
  await borrar('deleteExpense', { id: 'mal-cargado', updatedAt: guardado.updatedAt });
  assert.equal(await count('expenses', "id = 'mal-cargado'"), 0);
  const c = await copia('mal-cargado');
  assert.deepEqual([c.entity, c.action, c.before.amount, c.changed_by], ['gasto', 'borrar', 999000, ANA]);
  await borrar('deleteExpense', { id: 'mal-cargado', updatedAt: guardado.updatedAt });
  assert.equal(await count('erp_history', "record_id = 'mal-cargado'"), 1, 'repetirlo no falla ni duplica la copia');
});
test('borrar: no borra lo que cambió en otra ventana, ni sin decir qué versión se vio', async () => {
  await run('saveExpense', { expense: { ...gasto, id: 'editado-antes' } });
  const viejo = await gastoAsClient('editado-antes');
  await run('saveExpense', { expense: { ...viejo, amount: 5000 } });
  await assert.rejects(borrar('deleteExpense', { id: 'editado-antes', updatedAt: viejo.updatedAt }), /otra ventana/);
  await assert.rejects(borrar('deleteExpense', { id: 'editado-antes' }), /otra ventana/);
  await assert.rejects(borrar('deleteExpense', { id: 'malo; drop' }), /inválido/);
  for (const op of ['deleteSale', 'deleteExpense', 'deleteStockMove']) await assert.rejects(borrar(op, {}), /inválid/, op);
  const vigente = await gastoAsClient('editado-antes');
  await assert.rejects(transaction((client) => ops.deleteExpense(client, { id: 'editado-antes', updatedAt: vigente.updatedAt })), /cuenta/, 'sin saber quién borra, no borra');
  assert.equal(await count('expenses', "id = 'editado-antes'"), 1);
});
test('borrar: editar algo que otra persona borró avisa y no lo vuelve a crear', async () => {
  await run('saveExpense', { expense: { ...gasto, id: 'fantasma' } });
  await run('saveSale', { sale: { ...venta, id: 'fantasma-v' } });
  const [g, v] = [await gastoAsClient('fantasma'), await saleAsClient('fantasma-v')];
  await borrar('deleteExpense', { id: 'fantasma', updatedAt: g.updatedAt });
  await borrar('deleteSale', { id: 'fantasma-v', updatedAt: v.updatedAt });
  await assert.rejects(run('saveExpense', { expense: { ...g, notes: 'x' } }), /borró/);
  await assert.rejects(run('saveSale', { sale: { ...v, notes: 'x' } }), /borró/);
  assert.equal(await count('expenses', "id = 'fantasma'") + await count('sales', "id = 'fantasma-v'"), 0);
});
test('borrar: una venta devuelve sus mililitros al stock', async () => {
  const { readStock } = loadTs('src/lib/server/stockLevels.ts'); const { stockRows } = loadTs('src/lib/stock.ts');
  const nivel = async () => { const s = await readStock(db, ['B01']); return stockRows({ products: [], ...s, costPerMl: 0 })[0].ml; };
  await db.query("insert into public.stock_moves (id, code, kind, ml, created_at) values ('B01-c', 'B01', 'conteo', 100, '2026-10-01T12:00:00Z')");
  await run('saveSale', { sale: { ...venta, id: 'b-venta', items: [{ ...venta.items[0], code: 'B01' }] } });
  assert.equal(await nivel(), 70);
  await borrar('deleteSale', { id: 'b-venta', updatedAt: (await saleAsClient('b-venta')).updatedAt });
  assert.equal(await nivel(), 100); assert.equal((await copia('b-venta')).entity, 'venta');
});
test('borrar: la venta de un pedido web se borra recién cuando el pedido está cancelado', async () => {
  await insert(db, 'orders', { id: 'webborrar', ...pedido, order_id: 'AURA-BORRAR' });
  await run('confirmOrderAndRecordSale', { orderId: 'webborrar' });
  const pagada = await saleAsClient('web_webborrar');
  await assert.rejects(borrar('deleteSale', { id: 'web_webborrar', updatedAt: pagada.updatedAt }), /AURA-BORRAR.*cancel/i);
  await run('cancelOrderAndSale', { orderId: 'webborrar' });
  await borrar('deleteSale', { id: 'web_webborrar', updatedAt: (await saleAsClient('web_webborrar')).updatedAt });
  assert.equal(await count('sales', "id = 'web_webborrar'"), 0);
});
test('borrar: volver a importar el historial no trae de vuelta lo borrado', async () => {
  const rows = [{ key: 'sheet_aura_borrar_1_1_0', kind: 'expense', record: { ...gasto, id: 'sheet_aura_borrar_1_1_0' }, errors: [] }];
  await run('importLedger', { rows });
  await borrar('deleteExpense', { id: rows[0].key, updatedAt: (await gastoAsClient(rows[0].key)).updatedAt });
  const otra = await run('importLedger', { rows });
  assert.deepEqual([otra.created, otra.skipped, await count('expenses', `id = '${rows[0].key}'`)], [0, 1, 0]);
});
test('stock: corregir un movimiento guarda cómo estaba, conserva su hora y no pisa otro cambio', async () => {
  await run('saveStockMoves', { moves: [{ ...conteo, id: 'M-1', kind: 'entrada', ml: 5000, notes: 'lote' }] });
  const was = await movimiento('M-1');
  await borrar('editStockMove', { id: 'M-1', was, kind: 'salida', ml: 500.5, notes: ' muestras ' });
  const now = await movimiento('M-1');
  assert.deepEqual([now.kind, now.ml, now.notes, now.createdAt], ['salida', 500.5, 'muestras', was.createdAt]);
  const c = await copia('M-1'); assert.deepEqual([c.entity, c.action, Number(c.before.ml), c.before.kind], ['stock', 'editar', 5000, 'entrada']);
  await assert.rejects(borrar('editStockMove', { id: 'M-1', was, kind: 'entrada', ml: 1, notes: '' }), /otra ventana/);
  await assert.rejects(borrar('deleteStockMove', { id: 'M-1', was }), /otra ventana/);
  assert.equal((await movimiento('M-1')).ml, 500.5);
});
test('stock: un conteo se corrige pero no se convierte en entrada, ni una entrada en conteo; valida las cantidades', async () => {
  await run('saveStockMoves', { moves: [{ ...conteo, id: 'M-2', ml: 80 }] }); await run('saveStockMoves', { moves: [{ ...conteo, id: 'M-3', kind: 'entrada', ml: 80 }] });
  const [c, e] = [await movimiento('M-2'), await movimiento('M-3')];
  await assert.rejects(borrar('editStockMove', { id: 'M-2', was: c, kind: 'entrada', ml: 80, notes: '' }), /conteo/);
  await assert.rejects(borrar('editStockMove', { id: 'M-3', was: e, kind: 'conteo', ml: 80, notes: '' }), /conteo/);
  await assert.rejects(borrar('editStockMove', { id: 'M-2', was: c, kind: 'conteo', ml: -1, notes: '' }), /mililitros/);
  await assert.rejects(borrar('editStockMove', { id: 'M-3', was: e, kind: 'entrada', ml: 0, notes: '' }), /cuántos/);
  await borrar('editStockMove', { id: 'M-2', was: c, kind: 'conteo', ml: 0, notes: '' });
  assert.equal((await movimiento('M-2')).ml, 0);
});
test('stock: borrar un movimiento lo saca y deja copia; repetirlo no falla; uno que no existe no se edita', async () => {
  await run('saveStockMoves', { moves: [{ ...conteo, id: 'M-4', kind: 'entrada', ml: 33 }] });
  const was = await movimiento('M-4');
  await borrar('deleteStockMove', { id: 'M-4', was }); await borrar('deleteStockMove', { id: 'M-4', was });
  assert.equal(await count('stock_moves', "id = 'M-4'"), 0); assert.equal(await count('erp_history', "record_id = 'M-4'"), 1);
  await assert.rejects(borrar('editStockMove', { id: 'M-4', was, kind: 'entrada', ml: 1, notes: '' }), /borró/);
});
test('borrar: la copia no se ve desde el navegador y el servidor no la puede cambiar', async () => {
  for (const rol of [anon, user, caja, admin]) await assert.rejects(rol((c) => c.query('select * from public.erp_history')), /permission denied/);
  const server = (sql) => as('aura_server', {}, (c) => c.query(sql));
  assert.ok((await server('select * from public.erp_history')).rowCount > 0);
  assert.equal((await server("insert into public.erp_history (entity, action, record_id, before, changed_by) values ('gasto', 'borrar', 'x', '{}', 'y')")).rowCount, 1);
  await assert.rejects(server("update public.erp_history set changed_by = 'z'"), /permission denied/);
  await assert.rejects(server('delete from public.erp_history'), /permission denied/);
});

// ================================================================= Gift Cards
const giftOrder = { ...pedido, order_id: 'AURA-GIFT01', subtotal: 200000, total: 200000, items: [{ code: 'GIFT-CARD', name: 'Gift Card Äura', size: 'Digital', price: 100000, quantity: 2, giftCard: { recipient: 'Ana', sender: 'Luis', message: 'Feliz cumpleaños' } }] };
test('gift cards: una compra pública queda pendiente y no emite ni lee tarjetas', async () => {
  await anon((c) => insert(c, 'orders', { id: hex32(80), ...giftOrder, order_id: 'AURA-GIFTPUB' }));
  await assert.rejects(anon((c) => insert(c, 'gift_cards', { id: 'forged', amount: 100000, balance: 100000 })), /permission denied/);
  await assert.rejects(anon((c) => c.query('select * from public.gift_cards')), /permission denied/);
  await assert.rejects(anon((c) => insert(c, 'gift_card_payments', { order_code: 'AURA-GIFT01', order_id: 'gift1', amount: 100000, activated_at: 1 })), /permission denied/);
});
test('gift cards: confirmar dos veces emite una tarjeta por unidad y no inventa ventas de perfumes', async () => {
  await insert(db, 'orders', { id: 'gift1', ...giftOrder });
  await Promise.all([run('confirmOrderAndRecordSale', { orderId: 'gift1' }), run('confirmOrderAndRecordSale', { orderId: 'gift1' })]);
  assert.equal(await count('gift_cards', "order_id = 'gift1'"), 2);
  const card = await one("select * from public.gift_cards where id = 'gift1_0_0'");
  assert.equal(card.balance, 100000);
  assert.equal(card.expires_at - card.activated_at, 60 * 86400000);
  assert.equal(await count('sales', "id = 'web_gift1'"), 0);
  await run('confirmOrderAndRecordSale', { orderId: 'gift1', requireConfirmed: true });
  assert.equal((await one("select activated_at from public.gift_cards where id = 'gift1_0_0'")).activated_at, card.activated_at);
});
test('gift cards: el mismo pago en otro registro y montos bajo el mínimo se rechazan', async () => {
  await insert(db, 'orders', { id: 'duplicateGift', ...giftOrder });
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'duplicateGift' }), /otro registro/);
  await insert(db, 'orders', { id: 'smallGift', ...giftOrder, order_id: 'AURA-SMALL01', items: [{ ...giftOrder.items[0], price: 99999 }] });
  await assert.rejects(run('confirmOrderAndRecordSale', { orderId: 'smallGift' }), /mínimo/);
});
test('gift cards: saldo, vigencia y borrado no se tocan sin un canje trazable', async () => {
  await assert.rejects(admin((c) => c.query("update public.gift_cards set balance = 1 where id = 'gift1_0_0'")), /permission denied/);
  await assert.rejects(admin((c) => c.query("update public.gift_cards set expires_at = 1 where id = 'gift1_0_0'")), /permission denied/);
  await assert.rejects(admin((c) => c.query("delete from public.gift_cards where id = 'gift1_0_0'")), /permission denied/);
  await assert.rejects(db.query("update public.gift_cards set balance = 100001 where id = 'gift1_0_0'"), /check constraint/);
  await assert.rejects(db.query("update public.gift_cards set expires_at = expires_at + 1 where id = 'gift1_0_0'"), /check constraint/);
});
test('gift cards: el canje es idempotente, conserva saldo parcial y bloquea sobregiros', async () => {
  const redeem = (amount, reference, operationId, id = 'gift1_0_0') => run('redeemGiftCard', { id, amount, reference, operationId });
  await Promise.all([redeem(30000, 'VENTA-01', 'redemption-one'), redeem(30000, 'VENTA-01', 'redemption-one')]);
  assert.equal((await one("select balance from public.gift_cards where id = 'gift1_0_0'")).balance, 70000);
  assert.equal(await count('gift_card_redemptions', "gift_card_id = 'gift1_0_0'"), 1);
  await assert.rejects(redeem(30000, 'OTRA-VENTA', 'redemption-one'), /ya fue utilizado/);
  await assert.rejects(redeem(70001, 'VENTA-02', 'redemption-over'), /saldo/);
  await assert.rejects(redeem(10, '', 'redemption-empty'), /Indicá/);
  await assert.rejects(run('cancelOrderAndSale', { orderId: 'gift1' }), /utilizada/);
  await redeem(70000, 'VENTA-02', 'redemption-full');
  assert.equal((await one("select status from public.gift_cards where id = 'gift1_0_0'")).status, 'agotada');
  await assert.rejects(db.query("update public.gift_card_redemptions set amount = 1 where id = 'redemption-one'"), /check constraint/);
  await assert.rejects(admin((c) => c.query("update public.gift_card_redemptions set amount = 1")), /permission denied/);
});
test('gift cards: una tarjeta vencida no admite canjes', async () => {
  const expiredAt = Date.now() - 61 * 86400000;
  await db.query('update public.gift_cards set activated_at = $1, expires_at = $2 where id = $3', [expiredAt, expiredAt + 60 * 86400000, 'gift1_0_1']);
  await assert.rejects(run('redeemGiftCard', { id: 'gift1_0_1', amount: 10000, reference: 'VENTA-03', operationId: 'redemption-expired' }), /vencida/);
});
test('gift cards: cancelar un pedido sin canjes anula sus tarjetas y conserva el historial', async () => {
  await insert(db, 'orders', { id: 'giftCancel', ...giftOrder, order_id: 'AURA-GIFTCANCEL' });
  await run('confirmOrderAndRecordSale', { orderId: 'giftCancel' });
  await run('cancelOrderAndSale', { orderId: 'giftCancel' });
  assert.equal((await one("select status from public.gift_cards where id = 'giftCancel_0_0'")).status, 'anulada');
  assert.equal((await one("select status from public.orders where id = 'giftCancel'")).status, 'cancelado');
});
test('gift cards: un pedido mixto emite la tarjeta y lleva a Caja solo los perfumes', async () => {
  const items = [giftOrder.items[0], { code: 'A01', name: 'Perfume', size: '30 ML', price: 70000, quantity: 1 }];
  await insert(db, 'orders', { id: 'giftMixed', ...giftOrder, order_id: 'AURA-GIFTMIXED', items, subtotal: 270000, total: 263000, discount_percent: 10, discount_amount: 7000 });
  await run('confirmOrderAndRecordSale', { orderId: 'giftMixed' });
  const sale = await one("select * from public.sales where id = 'web_giftMixed'");
  assert.equal(sale.items.length, 1);
  assert.equal(sale.items[0].code, 'A01');
  assert.equal(sale.discount, 7000);
  assert.equal(sale.collected, 63000);
  assert.equal(await count('gift_cards', "order_id = 'giftMixed'"), 2);
});
