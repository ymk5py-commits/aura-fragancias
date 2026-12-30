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
