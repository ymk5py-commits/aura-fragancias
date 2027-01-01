/**
 * Stock de Caja: mililitros por código y su valor.
 * Existencia = último conteo + entradas − salidas − ml vendidos después de ese conteo.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTs } from './lib/load-ts.mjs';

const stock = loadTs('src/lib/stock.ts');
const erp = loadTs('src/lib/erp.ts');
const products = [
  { code: 'CC001', name: 'Uno' }, { code: 'DD040', name: 'Dos' }, { code: 'UU013', name: 'Tres', visible: false },
];
const move = (fields) => ({ id: `m-${Math.random()}`, code: 'CC001', kind: 'conteo', ml: 1000, notes: '', createdAt: '2026-12-10T15:00:00.123456+00:00', ...fields });
const item = (fields = {}) => ({ code: 'CC001', name: 'Uno', size: '30 ML', quantity: 1, unitPrice: 70000, unitCost: 17398, ...fields });
const sold = (fields = {}) => ({ id: 's', date: '2026-12-11', status: 'pagada', items: [item()], createdAt: '2026-12-11T14:00:00+00:00', ...fields });
const level = (moves, list = [], code = 'CC001') => stock.stockRows({ products, moves, sales: list, costPerMl: 186.6 }).find((r) => r.code === code);

test('el costo por ml sale de la receta de Costos, sin el packaging', () => {
  // 30% de 550 + 5% de 120 + 65% de 24 = 165 + 6 + 15,6
  assert.ok(Math.abs(stock.liquidCostPerMl(erp.INITIAL_RECIPE) - 186.6) < 1e-9);
});

test('cada código del catálogo tiene su renglón; sin conteo ni entradas queda sin cargar, no en cero', () => {
  const rows = stock.stockRows({ products, moves: [], sales: [sold()], costPerMl: 186.6 });
  assert.deepEqual([...rows.map((r) => r.code)], ['CC001', 'DD040', 'UU013']);
  assert.equal(rows[0].ml, null); assert.equal(rows[0].value, null);
});

test('vender descuenta los ml de la presentación por la cantidad y el valor acompaña', () => {
  const row = level([move()], [sold({ items: [item({ quantity: 2 }), item({ size: '50 ML' }), item({ code: 'DD040', size: '10 ML' })] })]);
  assert.equal(row.ml, 1000 - 60 - 50); assert.equal(row.soldMl, 110);
  assert.equal(row.value, Math.round(890 * 186.6));
});

test('una venta pendiente ya salió del depósito; una anulada devuelve los ml', () => {
  assert.equal(level([move()], [sold({ status: 'pendiente' })]).ml, 970);
  assert.equal(level([move()], [sold({ status: 'anulada' })]).ml, 1000);
});

test('entradas suman, salidas restan y un conteo nuevo reemplaza todo lo anterior', () => {
  const moves = [
    move({ createdAt: '2026-12-10T15:00:00Z' }),
    move({ kind: 'entrada', ml: 500, createdAt: '2026-12-12T15:00:00Z' }),
    move({ kind: 'salida', ml: 40, createdAt: '2026-12-13T15:00:00Z' }),
  ];
  assert.equal(level(moves, [sold()]).ml, 1000 + 500 - 40 - 30);
  const recount = [...moves, move({ ml: 700, createdAt: '2026-12-14T15:00:00Z' })];
  assert.equal(level(recount, [sold()]).ml, 700);
  assert.equal(level([...recount].reverse(), [sold()]).ml, 700, 'no depende del orden en que llegan');
});

test('las ventas del día del conteo: solo descuentan las cargadas después de contar', () => {
  const count = move({ createdAt: '2026-12-10T15:00:00Z' });
  assert.equal(level([count], [sold({ date: '2026-12-10', createdAt: '2026-12-10T14:59:00Z' })]).ml, 1000);
  assert.equal(level([count], [sold({ date: '2026-12-10', createdAt: '2026-12-10T15:01:00Z' })]).ml, 970);
});

test('cargar tarde una venta anterior al conteo no la descuenta dos veces', () => {
  assert.equal(level([move()], [sold({ date: '2026-12-08', createdAt: '2026-12-15T12:00:00Z' })]).ml, 1000);
});

test('un pedido web sigue la misma regla: manda la fecha de la venta, que es el día en que se confirmó', () => {
  const web = { sourceOrderId: 'abc' };
  assert.equal(level([move()], [sold({ ...web, date: '2026-12-11', createdAt: '2026-12-11T12:00:00Z' })]).ml, 970);
  // «Registrar en caja» un pedido viejo después de contar: ese frasco ya no estaba en el conteo.
  assert.equal(level([move()], [sold({ ...web, date: '2026-11-10', createdAt: '2026-12-15T12:00:00Z' })]).ml, 1000);
});

test('el día del conteo es el de Paraguay, no el de Londres', () => {
  // 11 dic 01:00 UTC = 10 dic 22:00 en Asunción: una venta del 11 es posterior aunque se haya cargado antes.
  const count = move({ createdAt: '2026-12-11T01:00:00Z' });
  assert.equal(level([count], [sold({ date: '2026-12-11', createdAt: '2026-12-11T00:30:00Z' })]).ml, 970);
});

test('un código nuevo puede empezar con una entrada, sin contar antes', () => {
  const entry = move({ kind: 'entrada', ml: 500 });
  assert.equal(level([entry], [sold({ date: '2026-12-01', createdAt: '2026-12-01T12:00:00Z' }), sold()]).ml, 470);
});

test('el tester no descuenta: no tiene ml definidos', () => {
  assert.equal(level([move()], [sold({ items: [item({ size: 'TESTER', quantity: 5 })] })]).ml, 1000);
});

test('un código escrito con espacios o minúsculas es el mismo código', () => {
  assert.equal(level([move()], [sold({ items: [item({ code: ' cc001 ' })] })]).ml, 970);
});

test('más vendido que cargado queda negativo a la vista y no resta del valorizado', () => {
  const row = level([move({ ml: 10 })], [sold()]);
  assert.equal(row.ml, -20); assert.equal(row.value, 0);
});

test('un código con stock que ya no está en el catálogo no desaparece', () => {
  const row = level([move({ code: 'ZZ999', ml: 200 })], [], 'ZZ999');
  assert.equal(row.ml, 200); assert.equal(row.name, '');
});

test('el total coincide con la suma de los renglones y cuenta lo que falta cargar', () => {
  const rows = stock.stockRows({ products, moves: [move({ ml: 333 }), move({ code: 'DD040', ml: 0 })], sales: [], costPerMl: 186.6 });
  const total = stock.stockTotals(rows);
  assert.equal(total.ml, 333); assert.equal(total.value, rows.reduce((s, r) => s + (r.value ?? 0), 0));
  assert.equal(total.withStock, 1); assert.equal(total.missing, 1); assert.equal(total.negative, 0);
});

test('los ml negativos no achican el total', () => {
  const rows = stock.stockRows({ products, moves: [move({ ml: 10 }), move({ code: 'DD040', ml: 100 })], sales: [sold()], costPerMl: 100 });
  const total = stock.stockTotals(rows);
  assert.equal(total.ml, 100); assert.equal(total.value, 10000); assert.equal(total.negative, 1);
});

test('la lectura de ventas arranca el día de la base vigente más vieja', () => {
  assert.equal(stock.stockSince([]), null);
  assert.equal(stock.stockSince([
    move({ createdAt: '2026-10-01T15:00:00Z' }), move({ createdAt: '2026-12-10T15:00:00Z' }),
    move({ code: 'DD040', kind: 'entrada', createdAt: '2026-12-05T02:00:00Z' }), move({ code: 'DD040', kind: 'entrada', createdAt: '2026-12-09T02:00:00Z' }),
  ]), '2026-12-04');
});

test('los mililitros se leen como los muestra la balanza o como se escriben en Paraguay, y lo dudoso no se adivina', () => {
  for (const [text, ml] of [
    ['1000', 1000], ['1.000', 1000], [' 12.500 ', 12500], ['1.000.000', 1000000], ['0', 0], ['25', 25],
    ['230.0', 230], ['310.7', 310.7], ['310,7', 310.7], ['42.45', 42.45], ['0.5', 0.5], ['1.5', 1.5], ['1,5', 1.5], ['1250.5', 1250.5], ['1.250,5', 1250.5], ['1.250,75', 1250.75], ['1.250,', 1250], ['1.00', 1],
    ['310.', 310], ['310,', 310],
  ]) assert.equal(stock.parseMl(text), ml, text);
  for (const text of ['', ' ', '.', ',', '1,000', '1.0000', '0.500', '310,777', '1,250.5', '1.250.5', '1.250.50', '3.10.7', '3,10,7', '1.25.000', '-5', '-5.5', '1e3', 'mil', '10 ml', '310.7 ml', '310 7']) assert.equal(stock.parseMl(text), null, JSON.stringify(text));
});

test('con decimales el stock y los totales salen exactos, sin restos de la suma', () => {
  const day = (n) => ({ createdAt: `2026-12-1${n}T15:00:00Z` });
  assert.equal(level([move({ ml: 310.7 })], [sold()]).ml, 280.7);
  assert.equal(level([move({ ml: 310.7 })], [sold()]).value, Math.round(280.7 * 186.6));
  assert.equal(level([move({ ml: 0.1 }), move({ kind: 'entrada', ml: 0.2, ...day(1) })]).ml, 0.3);
  // 0,3 − 0,1 − 0,2 deja un resto negativo en coma flotante: es cero, no un código por volver a contar.
  const empty = level([move({ ml: 0.3 }), move({ kind: 'salida', ml: 0.1, ...day(1) }), move({ kind: 'salida', ml: 0.2, ...day(2) })]);
  assert.ok(Object.is(empty.ml, 0), String(empty.ml));
  const total = stock.stockTotals(stock.stockRows({ products, moves: [move({ ml: 0.1 }), move({ code: 'DD040', ml: 0.2 })], sales: [], costPerMl: 186.6 }));
  assert.equal(total.ml, 0.3);
});

// ------------------------------------------------------------ vender sin stock
const shortages = (sale, { previous = null, moves = [move()], sales = [] } = {}) => stock.saleStock({ sale, previous, moves, sales }).filter((line) => line.short);
const fresh = (fields = {}) => ({ ...sold({ id: 'nueva', ...fields }), createdAt: undefined });

test('sin stock no se vende: ni en cero, ni sin cargar, ni más de lo que queda', () => {
  assert.equal(shortages(fresh(), { moves: [move({ ml: 30 })] }).length, 0, 'justo lo que queda se vende');
  const [line] = shortages(fresh(), { moves: [move({ ml: 29.99 })] });
  assert.equal(line.code, 'CC001'); assert.equal(line.available, 29.99); assert.equal(line.needed, 30);
  assert.equal(shortages(fresh(), { moves: [move({ ml: 0 })] })[0].available, 0);
  assert.equal(shortages(fresh({ items: [item({ code: 'DD040' })] }))[0].available, null, 'nunca se cargó');
  assert.equal(shortages(fresh({ items: [item({ code: ' dd040 ' })] }), { moves: [move({ code: 'DD040', ml: 30 })] }).length, 0, 'el código se compara sin espacios ni minúsculas');
});

test('se suma todo lo que la venta lleva del mismo código y se descuenta lo ya vendido', () => {
  const twoLines = [item({ size: '50 ML' }), item({ size: '10 ML', quantity: 2 })];
  assert.equal(shortages(fresh({ items: twoLines }), { moves: [move({ ml: 70 })] }).length, 0);
  assert.equal(shortages(fresh({ items: twoLines }), { moves: [move({ ml: 69 })] })[0].needed, 70);
  assert.equal(shortages(fresh(), { moves: [move({ ml: 50 })], sales: [sold()] })[0].available, 20);
  assert.equal(shortages(fresh(), { moves: [move({ ml: 50 })], sales: [sold({ status: 'anulada' })] }).length, 0, 'lo anulado volvió al stock');
  const mixed = shortages(fresh({ items: [item(), item({ code: 'DD040' })] }), { moves: [move(), move({ code: 'DD040', ml: 5 })] });
  assert.deepEqual([...mixed.map((l) => l.code)], ['DD040'], 'solo se marca el que falta');
});

test('los testers y las ventas anuladas no necesitan stock', () => {
  assert.equal(shortages(fresh({ items: [item({ size: 'TESTER' })] }), { moves: [move({ ml: 0 })] }).length, 0);
  assert.equal(shortages(fresh({ status: 'anulada' }), { moves: [move({ ml: 0 })] }).length, 0);
});

test('una venta anterior al conteo se puede registrar: el conteo ya la incluye', () => {
  const past = fresh({ date: '2026-12-08' });
  const [line] = stock.saleStock({ sale: past, previous: null, moves: [move({ ml: 0 })], sales: [] });
  assert.equal(line.short, false); assert.equal(line.deducts, false); assert.equal(line.after, 0);
  assert.equal(shortages(fresh({ date: '2026-12-10' }), { moves: [move({ ml: 0 })] }).length, 1, 'una venta nueva con la fecha del conteo sí descuenta');
});

test('editar una venta guardada no pide stock de nuevo, salvo que lleve más', () => {
  const saved = sold({ id: 'v1' }); const world = { previous: saved, moves: [move({ ml: 30 })], sales: [saved] };
  assert.equal(shortages({ ...saved, status: 'pendiente' }, world).length, 0);
  const [more] = shortages({ ...saved, items: [item({ quantity: 2 })] }, world);
  assert.equal(more.available, 30, 'lo que ya tenía la venta cuenta como disponible para ella'); assert.equal(more.needed, 60);
  // Ya estaba en negativo: cambiar el cliente o bajar la cantidad se permite; llevar más, no.
  const negative = { previous: sold({ id: 'v1', items: [item({ quantity: 3 })] }), moves: [move({ ml: 30 })], sales: [sold({ id: 'v1', items: [item({ quantity: 3 })] })] };
  assert.equal(shortages(sold({ id: 'v1', items: [item({ quantity: 3 })] }), negative).length, 0);
  assert.equal(shortages(sold({ id: 'v1', items: [item({ quantity: 2 })] }), negative).length, 0);
  assert.equal(shortages(sold({ id: 'v1', items: [item({ quantity: 4 })] }), negative).length, 1);
  // Código que nunca se cargó, en una venta ya guardada.
  const uncounted = sold({ id: 'v2', items: [item({ code: 'UU013' })] });
  assert.equal(shortages(uncounted, { previous: uncounted, sales: [uncounted] }).length, 0);
  assert.equal(shortages({ ...uncounted, items: [item({ code: 'UU013', quantity: 2 })] }, { previous: uncounted, sales: [uncounted] }).length, 1);
});

test('reactivar una venta anulada vuelve a pedir stock', () => {
  const cancelled = sold({ id: 'v1', status: 'anulada' });
  assert.equal(shortages({ ...cancelled, status: 'pagada' }, { previous: cancelled, moves: [move({ ml: 10 })], sales: [cancelled] }).length, 1);
  assert.equal(shortages({ ...cancelled, status: 'pagada' }, { previous: cancelled, moves: [move({ ml: 30 })], sales: [cancelled] }).length, 0);
  // Cargada y anulada antes del conteo del mismo día: el conteo encontró el perfume de vuelta, así que sale otra vez.
  const early = sold({ id: 'v2', status: 'anulada', date: '2026-12-10', createdAt: '2026-12-10T12:00:00Z' });
  const reopen = (ml) => stock.saleStock({ sale: { ...early, status: 'pagada' }, previous: early, moves: [move({ ml })], sales: [early] })[0];
  assert.equal(reopen(0).short, true);
  assert.equal(reopen(30).short, false); assert.equal(reopen(30).after, 0); assert.equal(reopen(30).deducts, true);
});

test('la tienda relee el stock como mucho cada 5 segundos, y una lectura fallida no queda guardada', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { recentStock } = loadTs('src/lib/server/stockLevels.ts');
  let reads = 0; let fail = false;
  const client = { query: async (sql) => {
    if (!sql.includes('stock_moves')) return { rows: [] };
    reads += 1;
    if (fail) throw new Error('sin conexión');
    return { rows: [{ id: 'a', code: 'CC001', kind: 'conteo', ml: '30.00', notes: '', created_at: new Date('2026-12-10T15:00:00Z') }] };
  } };
  const [one, two] = await Promise.all([recentStock(client), recentStock(client)]);
  assert.equal(one.CC001, 30); assert.equal(two.CC001, 30); assert.equal(reads, 1);
  t.mock.timers.tick(4_000); await recentStock(client); assert.equal(reads, 1);
  t.mock.timers.tick(2_000); fail = true;
  await assert.rejects(recentStock(client), /sin conexión/); assert.equal(reads, 2);
  fail = false;
  assert.equal((await recentStock(client)).CC001, 30); assert.equal(reads, 3);
});

test('las fechas de la base llegan como Date y no pierden los milisegundos', () => {
  // Así se corrigieron los conteos del 30/12: la corrección está 1 ms después del original.
  const rows = [move({ ml: 2300, createdAt: new Date('2026-12-30T13:52:49.123Z') }), move({ ml: 230, createdAt: new Date('2026-12-30T13:52:49.124Z') })];
  assert.equal(level(rows).ml, 230);
  const [line] = shortages(fresh({ date: '2026-12-30', items: [item({ quantity: 10 })] }), { moves: rows });
  assert.equal(line.available, 230);
});

test('el aviso dice qué código falta y cuánto queda', () => {
  const text = (list) => stock.stockIssue(list);
  assert.equal(text([]), null);
  assert.match(text([{ code: 'CC001', available: 17.7, needed: 30 }]), /CC001.*17,7 ml.*30 ml/);
  assert.match(text([{ code: 'CC009', available: 0, needed: 30 }]), /CC009 no tiene stock/);
  assert.match(text([{ code: 'CC009', available: -20, needed: 30 }]), /CC009 no tiene stock/);
  assert.match(text([{ code: 'DD019', available: null, needed: 30 }]), /DD019 no tiene stock cargado/);
  const two = text([{ code: 'CC009', available: 0, needed: 30 }, { code: 'DD019', available: null, needed: 10 }]);
  assert.match(two, /CC009/); assert.match(two, /DD019/);
});

// ------------------------------------------------------------ valor de venta
test('valor de venta: frascos enteros de cada código por el precio de la presentación', () => {
  const rows = stock.stockRows({ products, moves: [move({ ml: 258.8 }), move({ code: 'DD040', ml: 49.9 })], sales: [], costPerMl: 186.6 });
  const values = stock.saleValues(rows, { '50 ML': 120000, '10 ML': 30000, TESTER: 6000, '30 ML': 70000, '100 ML': 0 });
  assert.deepEqual([...values.map((v) => v.size)], ['10 ML', '30 ML', '50 ML'], 'sin tester ni presentaciones sin precio, de menor a mayor');
  const [ten, thirty, fifty] = values;
  assert.equal(ten.units, 25 + 4); assert.equal(ten.value, 29 * 30000); assert.equal(ten.leftMl, 18.7);
  assert.equal(thirty.units, 8 + 1); assert.equal(thirty.value, 9 * 70000);
  assert.equal(fifty.units, 5 + 0, 'el resto de un código no completa el frasco de otro'); assert.equal(fifty.value, 600000); assert.equal(fifty.leftMl, 58.7);
});

test('valor de venta: lo que está en cero, en negativo o sin cargar no suma', () => {
  assert.equal(stock.bottles(null, '10 ML'), 0); assert.equal(stock.bottles(-50, '10 ML'), 0); assert.equal(stock.bottles(0, '10 ML'), 0);
  assert.equal(stock.bottles(9.99, '10 ML'), 0); assert.equal(stock.bottles(10, '10 ML'), 1); assert.equal(stock.bottles(60.0, '30 ML'), 2);
  assert.equal(stock.bottles(500, 'TESTER'), 0);
  const [ten] = stock.saleValues([{ code: 'A', name: '', ml: -50 }, { code: 'B', name: '', ml: null }], { '10 ML': 30000 });
  assert.equal(ten.units, 0); assert.equal(ten.value, 0); assert.equal(ten.leftMl, 0);
});

// ------------------------------------------------------------ tienda
test('tienda: marca sin stock solo las presentaciones que no entran en lo que queda', () => {
  assert.deepEqual([...stock.soldOutSizes(50)], []);
  assert.deepEqual([...stock.soldOutSizes(49.99)], ['50 ML']);
  assert.deepEqual([...stock.soldOutSizes(17.7)], ['30 ML', '50 ML']);
  for (const none of [0, -5, 9.9, null]) assert.deepEqual([...stock.soldOutSizes(none)], ['10 ML', '30 ML', '50 ML'], String(none));
});

test('valida los movimientos antes de guardar', () => {
  const ok = { id: 'STOCK-1', code: 'CC001', kind: 'conteo', ml: 0, notes: '' };
  assert.equal(stock.validateStockMove(ok), null, 'contar cero es válido');
  assert.equal(stock.validateStockMove({ ...ok, kind: 'entrada', ml: 500 }), null);
  assert.equal(stock.validateStockMove({ ...ok, ageMs: 86400000 }), null);
  for (const ml of [230, 310.7, 42.45, 0.01, 999999.99, 1000000]) assert.equal(stock.validateStockMove({ ...ok, ml }), null, String(ml));
  for (const bad of [
    { kind: 'entrada', ml: 0 }, { kind: 'salida', ml: 0 }, { ml: -1 }, { ml: -0.5 }, { ml: 310.777 }, { ml: 0.001 }, { ml: 1000000.01 }, { ml: NaN }, { ml: Infinity }, { ml: '100' }, { ml: '310.7' }, { ml: null }, { ml: 1e9 },
    { ageMs: -1 }, { ageMs: 1.5 }, { ageMs: '5' }, { ageMs: 86400001 }, { kind: 'otro' }, { code: '' }, { code: 'x'.repeat(61) }, { id: '' }, { id: 'a/b' }, { notes: 'x'.repeat(301) }, { notes: null },
  ]) assert.ok(stock.validateStockMove({ ...ok, ...bad }), JSON.stringify(bad));
  assert.match(stock.validateStockMove({ ...ok, ml: 1500000 }), /máximo/);
  assert.ok(stock.validateStockMove(null));
});

test('tienda: el carrito se controla por código, sumando presentaciones, sin decir cuántos mililitros quedan', () => {
  const levels = { CC001: 60, DD040: 5 };
  const line = (code, size, quantity) => ({ code, size, quantity });
  const check = (lines, stockLevels = levels) => JSON.parse(JSON.stringify(stock.cartShort(lines, stockLevels)));
  assert.deepEqual(check([line('CC001', '30 ML', 2)]), []);
  assert.deepEqual(check([line('CC001', '50 ML', 1), line('CC001', '10 ML', 1)]), []);
  assert.deepEqual(check([line('CC001', '50 ML', 1), line('cc001', '30 ML', 1)]), [{ code: 'CC001', soldOut: false }]);
  assert.deepEqual(check([line('DD040', '10 ML', 1), line('UU013', '10 ML', 1)]), [{ code: 'DD040', soldOut: true }, { code: 'UU013', soldOut: true }]);
  assert.deepEqual(check([line('UU013', '50 ML', 9)], null), [], 'sin stock cargado en el sistema no se controla');
});

test('tienda: el pedido de control valida lo que manda el navegador', () => {
  const ok = [{ code: 'CC001', size: '30 ML', quantity: 1 }];
  assert.deepEqual(JSON.parse(JSON.stringify(stock.parseCartLines({ items: [{ ...ok[0], extra: 'x' }] }))), ok);
  for (const bad of [null, 'x', [], {}, { items: 'x' }, { items: [] }, { items: Array(51).fill(ok[0]) },
    ...[{ code: '' }, { code: 5 }, { code: 'x'.repeat(61) }, { size: '20 ML' }, { size: 'TESTER' }, { size: null }, { quantity: 0 }, { quantity: 1.5 }, { quantity: '2' }, { quantity: 1001 }].map((c) => ({ items: [{ ...ok[0], ...c }] })),
  ]) assert.equal(stock.parseCartLines(bad), null, JSON.stringify(bad)?.slice(0, 80));
});

test('tienda: si la presentación elegida no tiene stock se ofrece la más grande que entra', () => {
  const { isSoldOut, sizeInStock } = loadTs('src/lib/availability.ts');
  const sizes = ['10 ML', '30 ML', '50 ML'];
  assert.equal(sizeInStock({}, sizes, '30 ML'), '30 ML');
  assert.equal(sizeInStock({ soldOut: ['50 ML'] }, sizes, '50 ML'), '30 ML');
  assert.equal(sizeInStock({ soldOut: ['30 ML', '50 ML'] }, sizes, '30 ML'), '10 ML');
  assert.equal(sizeInStock({ soldOut: sizes }, sizes, '30 ML'), '30 ML');
  assert.equal(isSoldOut({}, '30 ML'), false); assert.equal(isSoldOut({ soldOut: ['30 ML'] }, '30 ML'), true);
});

// Para reponer: menos de un frasco de 50 ml, o menos de lo que se vende en los 21 días que macera un lote nuevo.
const HOY = '2026-12-31';
const contado = (code, ml) => move({ code, ml, createdAt: '2026-12-30T15:00:00Z' });
const vendido = (code, date, quantity = 1, fields = {}) => sold({ id: `${code}-${date}-${quantity}`, date, createdAt: `${date}T14:00:00Z`, items: [item({ code, size: '10 ML', quantity })], ...fields });
const reponer = (moves, list = [], catalogo = products) =>
  stock.lowStock({ rows: stock.stockRows({ products: catalogo, moves, sales: list, costPerMl: 0 }), products: catalogo, sales: list, today: HOY });
const codigos = (list) => list.map((low) => low.code);

test('reponer: avisa cuando no queda ni un frasco de 50 ml, aunque no se venda', () => {
  assert.deepEqual(codigos(reponer([contado('CC001', 49.9), contado('DD040', 50)])), ['CC001']);
  const [low] = reponer([contado('CC001', 49.9)]);
  assert.equal(low.ml, 49.9); assert.equal(low.daysLeft, null, 'sin ventas no se inventa para cuántos días alcanza');
});

test('reponer: avisa antes si a ese ritmo se termina en menos de 21 días', () => {
  // 270 ml en 30 días son 9 ml por día: 189 ml alcanzan justo para 21 días.
  const ventas = [vendido('CC001', '2026-12-10', 27)];
  assert.deepEqual(codigos(reponer([contado('CC001', 189)], ventas)), []);
  const [low] = reponer([contado('CC001', 105.1)], ventas);
  assert.equal(low.daysLeft, 11); assert.equal(low.recentMl, 270);
});

test('reponer: el ritmo es el de los últimos 30 días, sin ventas anuladas ni testers', () => {
  const nivel = [contado('CC001', 60)];
  assert.deepEqual(codigos(reponer(nivel, [vendido('CC001', '2026-12-02', 10)])), ['CC001'], 'el día 30 cuenta');
  assert.deepEqual(codigos(reponer(nivel, [vendido('CC001', '2026-12-01', 10)])), [], 'el día 31 ya no');
  assert.deepEqual(codigos(reponer(nivel, [vendido('CC001', '2026-12-20', 10, { status: 'anulada' })])), []);
  assert.deepEqual(codigos(reponer(nivel, [vendido('CC001', '2026-12-20', 10, { items: [item({ size: 'TESTER', quantity: 90 })] })])), []);
});

test('reponer: una venta con fecha adelantada no cambia el ritmo', () => {
  assert.deepEqual(codigos(reponer([contado('CC001', 300)], [vendido('CC001', '2027-01-15', 20)])), []);
});

test('reponer: en cero y en negativo también avisa; lo que nunca se contó, no', () => {
  const lista = reponer([contado('CC001', 0), contado('DD040', 10)], [vendido('DD040', '2026-12-31', 2)]);
  assert.deepEqual(codigos(lista), ['DD040', 'CC001'], 'primero lo que menos tiene');
  assert.equal(lista[0].ml, -10); assert.equal(lista[0].daysLeft, 0);
  assert.equal(lista[1].daysLeft, null);
});

test('reponer: no pide reponer un perfume oculto ni uno que ya no está en el catálogo', () => {
  const catalogo = [{ code: 'CC001', name: 'Uno', visible: false }, { code: 'DD040', name: 'Dos', visible: true }];
  assert.deepEqual(codigos(reponer([contado('CC001', 5), contado('DD040', 5), contado('ZZ999', 5)], [], catalogo)), ['DD040']);
});

test('reponer: ordena por urgencia: lo agotado, después lo que se termina antes y al final lo que casi no se vende', () => {
  const catalogo = ['A1', 'A2', 'A3', 'A4', 'A5'].map((code) => ({ code, name: code }));
  const moves = [contado('A1', 20), contado('A2', 100), contado('A3', 0), contado('A4', 40), contado('A5', 30)];
  const ventas = [vendido('A2', '2026-12-15', 30), vendido('A4', '2026-12-15', 30)];
  assert.deepEqual(codigos(reponer(moves, ventas, catalogo)), ['A3', 'A4', 'A2', 'A1', 'A5']);
});

test('reponer: las ventas se leen desde hace 30 días aunque el conteo sea de ayer, y eso no cambia el stock', () => {
  const moves = [contado('CC001', 100)];
  assert.equal(stock.salesSince(moves, HOY), '2026-12-02');
  assert.equal(stock.salesSince([move({ createdAt: '2026-11-05T15:00:00Z' })], HOY), '2026-11-05', 'un conteo más viejo manda');
  assert.equal(stock.salesSince([], HOY), null);
  assert.equal(level(moves, [vendido('CC001', '2026-12-10', 5)]).ml, 100);
});

test('reponer: el motivo se explica en palabras', () => {
  const texto = (fields) => stock.lowReason({ code: 'CC001', name: 'Uno', ml: 40, recentMl: 0, daysLeft: null, ...fields });
  assert.equal(texto({ ml: 0 }), 'Se terminó');
  assert.equal(texto({ ml: -10, daysLeft: 0 }), 'En negativo, hay que contarlo');
  assert.equal(texto({ daysLeft: 11 }), 'Alcanza para unos 11 días');
  assert.equal(texto({ daysLeft: 1 }), 'Alcanza para 1 día');
  assert.equal(texto({ daysLeft: 0 }), 'No alcanza para un día');
  assert.equal(texto({ daysLeft: 75 }), 'No llega a un frasco de 50 ml');
  assert.equal(texto({}), 'No llega a un frasco de 50 ml');
});

test('corregir: cuánto queda si se cambia o se borra un movimiento, antes de guardarlo', () => {
  const moves = [
    move({ id: 'viejo', ml: 200, createdAt: '2026-12-01T15:00:00Z' }),
    move({ id: 'nuevo', ml: 500, createdAt: '2026-12-10T15:00:00Z' }),
    move({ id: 'lote', kind: 'entrada', ml: 1000, createdAt: '2026-12-12T15:00:00Z' }),
  ];
  const ventas = [sold({ id: 'a', date: '2026-12-05', createdAt: '2026-12-05T14:00:00Z' }), sold({ id: 'b' })];
  const sin = (id) => stock.levelOf('CC001', moves.filter((m) => m.id !== id), ventas);
  assert.equal(stock.levelOf('CC001', moves, ventas), 500 + 1000 - 30);
  assert.equal(sin('lote'), 470);
  assert.equal(sin('nuevo'), 200 + 1000 - 60, 'vuelve a valer el conteo anterior, con lo vendido desde entonces');
  assert.equal(sin('viejo'), 1470, 'un conteo ya reemplazado no cambia nada');
  assert.equal(stock.levelOf('CC001', [], ventas), null);
});

// ----------------------------------------------------------------- botellas y bolsas
const { packaging, bagCost } = erp.INITIAL_RECIPE;
const supplies = (moves, sales = [], recipe = {}) => stock.supplyRows({ packaging, bagCost, ...recipe, moves, sales });
const supply = (rows, code) => rows.find((row) => row.code === code);
const units = (code, ml, fields = {}) => move({ code, ml, ...fields });

test('envases: una botella por cada presentación de Costos, nada para el tester, y la bolsa aparte: una sola para todas', () => {
  const rows = supplies([], [], { packaging: { ...packaging, '100 ML': { ...packaging['50 ML'], bottle: 9000 } } });
  assert.deepEqual(rows.map((row) => row.code), ['BOTELLA-10', 'BOTELLA-30', 'BOTELLA-50', 'BOTELLA-100', 'BOLSA']);
  assert.equal(supply(rows, 'BOLSA').size, null);
  assert.ok(rows.every((row) => row.units === null && row.value === null), 'sin contar queda sin cargar, no en cero');
  assert.equal(stock.stockLabel('BOTELLA-100'), 'Botella de 100 ml'); assert.equal(stock.stockLabel('BOLSA'), 'Bolsas');
  assert.equal(stock.stockLabel('CC001'), 'CC001');
});

test('envases: cada frasco vendido descuenta una botella de su presentación, de cualquier perfume', () => {
  const moves = [units('BOTELLA-10', 40), units('BOTELLA-30', 20)];
  const sales = [sold({ items: [item({ size: '10 ML', quantity: 3 }), item({ code: 'DD040', size: '10 ML', quantity: 2 }), item(), item({ size: 'TESTER', quantity: 4 })] })];
  const rows = supplies(moves, sales);
  assert.equal(supply(rows, 'BOTELLA-10').units, 35); assert.equal(supply(rows, 'BOTELLA-10').sold, 5);
  assert.equal(supply(rows, 'BOTELLA-30').units, 19);
  assert.equal(supply(rows, 'BOTELLA-50').units, null, 'lo que no se contó no queda en negativo');
  assert.equal(supply(rows, 'BOTELLA-10').value, 35 * packaging['10 ML'].bottle);
});

test('bolsas: cada venta descuenta las que lleva, sin importar cuántos frascos ni de qué tamaño', () => {
  const moves = [units('BOLSA', 200)];
  const many = [item({ size: '10 ML', quantity: 5 }), item({ size: '50 ML' }), item({ size: 'TESTER' })];
  assert.equal(supply(supplies(moves, [sold({ items: many, bags: 1 })]), 'BOLSA').units, 199);
  assert.equal(supply(supplies(moves, [sold({ items: many, bags: 3 })]), 'BOLSA').units, 197);
  assert.equal(supply(supplies(moves, [sold({ bags: 0 })]), 'BOLSA').units, 200);
  assert.equal(supply(supplies(moves, [sold({ bags: 2, status: 'anulada' })]), 'BOLSA').units, 200, 'anular la devuelve');
  for (const bags of [undefined, null]) assert.equal(supply(supplies(moves, [sold({ bags })]), 'BOLSA').units, 200, 'una venta de antes no dice cuántas llevó');
  const row = supply(supplies(moves, [sold({ bags: 2 })]), 'BOLSA');
  assert.equal(bagCost, 1300, '200 bolsas a Gs. 240.000 más Gs. 20.000 de delivery'); assert.equal(row.value, 198 * 1300); assert.equal(row.sold, 2);
});

test('bolsas: lo que se cargó por tamaño antes de separarlas no cuenta como bolsa ni como perfume', () => {
  const old = [units('BOLSA-10', 43), units('BOLSA-100', 50)];
  assert.deepEqual(supplies(old).map((row) => [row.code, row.units]), [['BOTELLA-10', null], ['BOTELLA-30', null], ['BOTELLA-50', null], ['BOLSA', null]]);
  assert.deepEqual(stock.stockRows({ products, moves: old, sales: [], costPerMl: 186.6 }).map((row) => row.ml), [null, null, null]);
  assert.equal(stock.stockLabel('BOLSA-10'), 'Bolsa para 10 ml'); assert.ok(stock.isSupply('BOLSA-10'));
});

test('envases: siguen las reglas del stock: entradas, salidas, conteos, ventas anuladas y anteriores al conteo', () => {
  for (const code of ['BOTELLA-30', 'BOLSA']) {
    const moves = [units(code, 9), units(code, 50, { kind: 'entrada', createdAt: '2026-12-11T15:00:00Z' }), units(code, 4, { kind: 'salida', createdAt: '2026-12-12T15:00:00Z' })];
    const left = (fields) => supply(supplies(moves, [sold({ bags: 1, ...fields })]), code).units;
    assert.equal(left(), 9 + 50 - 4 - 1); assert.equal(left({ status: 'anulada' }), 55); assert.equal(left({ date: '2026-12-09' }), 55);
    assert.equal(stock.levelOf(code, moves, [sold({ bags: 1 })]), 54, 'la vista previa de una corrección da lo mismo');
  }
});

test('envases: sin costo cargado no se inventa un valor, y en negativo no resta', () => {
  const rows = supplies([units('BOTELLA-10', 2), units('BOLSA', 8)], [sold({ items: [item({ size: '10 ML', quantity: 5 })] })], { bagCost: 0 });
  assert.equal(supply(rows, 'BOTELLA-10').units, -3); assert.equal(supply(rows, 'BOTELLA-10').value, 0);
  assert.equal(supply(rows, 'BOLSA').value, null);
});

test('envases: una presentación que se quitó de Costos no desaparece si tiene unidades cargadas', () => {
  const rows = supplies([units('BOTELLA-200', 6)]);
  assert.equal(supply(rows, 'BOTELLA-200').units, 6); assert.equal(supply(rows, 'BOTELLA-200').value, null);
});

test('envases: avisa con menos de 5 unidades, de lo más urgente a lo menos; con 5 y sin contar, no', () => {
  const low = stock.lowSupplies(supplies([units('BOTELLA-10', 4), units('BOTELLA-50', 5), units('BOTELLA-30', 0), units('BOLSA', 1)]));
  assert.deepEqual(low.map((row) => [row.code, row.units]), [['BOTELLA-30', 0], ['BOLSA', 1], ['BOTELLA-10', 4]]);
  assert.deepEqual(low.map(stock.supplyReason), ['no quedan', 'queda 1', 'quedan 4']);
  const negative = stock.lowSupplies(supplies([units('BOTELLA-30', 0)], [sold()]));
  assert.equal(stock.supplyReason(negative[0]), 'en negativo, hay que contarlas');
});

test('envases: no se mezclan con los perfumes, ni en la lista, ni en los totales, ni en lo que falta reponer', () => {
  const moves = [move(), units('BOTELLA-30', 3)];
  const rows = stock.stockRows({ products, moves, sales: [sold()], costPerMl: 186.6 });
  assert.deepEqual(rows.map((row) => row.code), ['CC001', 'DD040', 'UU013']);
  assert.equal(stock.stockTotals(rows).ml, 970);
});

test('envases: quedarse sin botellas o bolsas avisa, pero no impide guardar la venta', () => {
  const lines = stock.saleStock({ sale: sold({ id: 'nueva', bags: 1 }), previous: null, moves: [move(), units('BOTELLA-30', 0), units('BOLSA', 0)], sales: [] });
  assert.deepEqual(lines.map((line) => [line.code, line.short]), [['CC001', false]]);
});

test('envases: la tienda no los ve, y cargarlos antes que los perfumes no la deja sin stock', async () => {
  const { stockByCode } = loadTs('src/lib/server/stockLevels.ts');
  const row = (code) => ({ id: code, code, kind: 'conteo', ml: '30.00', notes: '', created_at: new Date('2026-12-10T15:00:00Z') });
  const client = (...codes) => ({ query: async (sql) => ({ rows: sql.includes('stock_moves') ? codes.map(row) : [] }) });
  assert.equal(await stockByCode(client('BOTELLA-10', 'BOLSA', 'BOLSA-10')), null);
  assert.deepEqual(await stockByCode(client('BOTELLA-10', 'CC001')), { CC001: 30 });
});

test('envases: se cargan en unidades enteras y se leen y escriben como unidades', () => {
  const good = { id: 'STOCK-1', code: 'BOTELLA-10', kind: 'conteo', ml: 48, notes: '' };
  assert.equal(stock.validateStockMove(good), null);
  assert.match(stock.validateStockMove({ ...good, ml: 4.5 }), /unidades enteras/);
  assert.match(stock.validateStockMove({ ...good, ml: -1 }), /unidades enteras/);
  assert.match(stock.validateStockMove({ ...good, kind: 'entrada', ml: 0 }), /cuántas unidades/);
  assert.equal(stock.parseAmount('BOTELLA-10', '1.000'), 1000); assert.equal(stock.parseAmount('BOTELLA-10', '4,5'), null); assert.equal(stock.parseAmount('CC001', '4,5'), 4.5);
  assert.equal(stock.formatAmount('BOLSA', 1), '1 unidad'); assert.equal(stock.formatAmount('BOLSA', 1200), '1.200 unidades'); assert.equal(stock.formatAmount('CC001', 4.5), '4,5 ml');
});
