import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

export function loadTs(file, imports = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, Intl, URLSearchParams, require: (name) => {
    assert.ok(name in imports, `Unexpected import ${name}`); return imports[name];
  } });
  return exports;
}
export const sales = loadTs('../src/lib/sales.ts');
export const erp = loadTs('../src/lib/erp.ts', { './sales': sales });
export const sale = {
  id: 'VENTA-test', date: '2026-10-04', customer: 'Cliente prueba', phone: '', channel: 'WhatsApp', paymentMethod: 'Transferencia', status: 'pagada',
  items: [{ code: 'CC001', name: 'Perfume', size: '30 ML', quantity: 2, unitPrice: 50000, unitCost: 17398 }],
  discount: 10000, deliveryCharged: 12000, deliveryActual: 10900, otherCosts: 500, collected: 102000, notes: '',
};
export const expense = { id: 'GASTO-test', date: '2026-10-04', type: 'Operativo', category: 'Internet', description: 'Servicio mensual', payee: '', amount: 10000, paymentMethod: 'Transferencia', status: 'pagado', notes: '' };

test('size round-trip restores historical cost and price, while new sizes use parameters', () => {
  const original = { ...sale.items[0], size: '10 ML', unitPrice: 30000, unitCost: 7932 };
  const changed = sales.changeSaleSize(original, '30 ML', sales.INITIAL_COSTS, { '10 ML': 30000, '30 ML': 70000, '50 ML': 120000 }, original);
  assert.equal(changed.unitCost, 14898);
  const restored = sales.changeSaleSize(changed, '10 ML', sales.INITIAL_COSTS, { '10 ML': 30000, '30 ML': 70000, '50 ML': 120000 }, original);
  assert.equal(restored.unitCost, 7932); assert.equal(restored.unitPrice, 30000);
});
test('historical costs survive price, quantity, customer and parameter changes', () => {
  const previous = { ...sale, items: [{ ...sale.items[0], lineId: 'a', unitCost: 7932 }] };
  const revised = { ...previous, customer: 'Otro cliente', items: [{ ...previous.items[0], quantity: 3, unitPrice: 60000 }] };
  const checked = sales.enforceSaleCosts(revised, previous, { ...sales.INITIAL_COSTS, '30 ML': 99999 }, 1300);
  assert.equal(checked.items[0].unitCost, 7932);
  assert.throws(() => sales.enforceSaleCosts({ ...revised, items: [{ ...revised.items[0], unitCost: 99999 }] }, previous, sales.INITIAL_COSTS, 1300), /histórico/);
});
test('deleting a line preserves the remaining cost; new lines use current parameters', () => {
  const previous = { ...sale, items: [{ ...sale.items[0], unitCost: 1111 }, { ...sale.items[0], unitCost: 2222 }] };
  const remaining = { ...previous.items[1], lineId: 'legacy_1' };
  const fresh = { ...sale.items[0], lineId: 'new_line', unitCost: 14898 };
  const checked = sales.enforceSaleCosts({ ...sale, items: [remaining, fresh] }, previous, sales.INITIAL_COSTS, 1300);
  assert.equal(checked.items[0].unitCost, 2222); assert.equal(checked.items[1].unitCost, 14898);
});
test('rejects obsolete parameters on new sales and duplicate line identities', () => {
  assert.throws(() => sales.enforceSaleCosts(sale, null, { ...sales.INITIAL_COSTS, '30 ML': 20000 }, 1300), /parametrizado cambió/);
  const item = { ...sale.items[0], lineId: 'same' };
  assert.throws(() => sales.enforceSaleCosts({ ...sale, items: [item, item] }, null, { ...sales.INITIAL_COSTS, '30 ML': 17398 }, 1300), /repetidas/);
});

test('sale totals include quantity, discount, delivery margin and fees exactly once', () => {
  const t = sales.saleTotals(sale);
  assert.equal(t.total, 102000); assert.equal(t.productCost, 34796); assert.equal(t.deliveryDifference, 1100); assert.equal(t.profit, 55804);
  assert.equal(sales.validateSale(sale), null);
});
test('delivery subsidy reduces profit rather than increasing it', () => {
  const t = sales.saleTotals({ ...sale, deliveryCharged: 0, deliveryActual: 20000 });
  assert.equal(t.deliveryDifference, -20000); assert.equal(t.profit, 34704);
});
test('unknown cost leaves profit unknown; zero is a valid explicit cost', () => {
  assert.equal(sales.saleTotals({ ...sale, items: [{ ...sale.items[0], unitCost: null }] }).profit, null);
  assert.equal(sales.saleTotals({ ...sale, items: [{ ...sale.items[0], unitCost: 0 }] }).profit, 90600);
});
test('rejects fractional quantities, negative amounts, overpayment and invalid dates', () => {
  for (const patch of [{ items: [{ ...sale.items[0], quantity: 1.5 }] }, { discount: -1 }, { collected: 102001 }, { date: '2026-02-30' }, { items: [] }]) assert.ok(sales.validateSale({ ...sale, ...patch }));
  assert.equal(sales.validateSale({ ...sale, status: 'pendiente', collected: 20000 }), null);
});
test('recipe reproduces the current COSTOS tab without changing historical sales', () => {
  for (const size of sales.SALE_SIZES) assert.equal(erp.recipeCost(erp.INITIAL_RECIPE, size).total, sales.INITIAL_COSTS[size]);
  assert.equal(sale.items[0].unitCost, 17398);
  assert.ok(erp.validateRecipe({ ...erp.INITIAL_RECIPE, essencePercent: 99 }));
});
test('operating result and cash flow treat merchandise, investment and withdrawals separately', () => {
  const expenses = [expense, { ...expense, id: 'm', type: 'Mercadería', amount: 30000 }, { ...expense, id: 'r', type: 'Retiro', amount: 5000 }, { ...expense, id: 'i', type: 'Inversión', amount: 7000 }, { ...expense, id: 'p', status: 'pendiente', amount: 4000 }, { ...expense, id: 'v', status: 'anulado', amount: 99999 }];
  const result = erp.erpSummary([sale, { ...sale, id: 'void', status: 'anulada' }], expenses);
  assert.equal(result.netProfit, 41804); assert.equal(result.cashFlow, 38600); assert.equal(result.payable, 4000); assert.equal(result.count, 1);
});
test('missing costs do not show a misleading net profit', () => {
  assert.equal(erp.erpSummary([{ ...sale, items: [{ ...sale.items[0], unitCost: null }] }], []).netProfit, null);
});
test('order import keeps discounts, shipping, original prices and stable identity', () => {
  const order = { id: 'order1', orderId: 'AURA-1', name: 'Cliente', phone: '', total: 90000, shippingCost: 12000, paymentMethod: 'pagopar', paidAt: Date.parse('2026-10-04T01:00:00Z'), items: [{ code: 'A', name: 'Perfume', size: '30 ML', quantity: 2, price: 50000 }] };
  const result = sales.orderToSale(order, sales.INITIAL_COSTS, 1300);
  assert.equal(result.id, 'web_order1'); assert.equal(result.discount, 10000); assert.equal(result.collected, 102000); assert.equal(result.date, '2026-10-03'); assert.equal(result.paymentMethod, 'Tarjeta'); assert.equal(sales.validateSale(result), null);
});
test('CSV places shared delivery and totals on only one line of a multi-item sale and escapes formulas', () => {
  const csv = sales.salesCsv([{ ...sale, customer: '=HYPERLINK("bad")', items: [...sale.items, { ...sale.items[0], code: 'DD001' }] }]);
  assert.ok(csv.includes("'=HYPERLINK")); const rows = csv.split('\r\n'); assert.equal(rows.length, 3);
  assert.equal((csv.match(/"12000"/g) || []).length, 1);
});
test('expenses require complete descriptions and integer guaranies', () => {
  assert.equal(erp.validateExpense(expense), null); assert.ok(erp.validateExpense({ ...expense, amount: 214.914 })); assert.ok(erp.validateExpense({ ...expense, date: '2026-02-30' }));
});

// ---- Presentaciones (ML) creadas en Costos ----
const withSize = (size, pack = { bottle: 9000, box: 2500, bag: 3500, label: 500, largeLabel: 900, other: 100 }, price) => ({
  ...erp.INITIAL_RECIPE,
  packaging: { ...erp.INITIAL_RECIPE.packaging, [size]: pack },
  ...(price === undefined ? {} : { prices: { [size]: price } }),
});
test('a size created in Costos is sold in Caja: valid sale, sorted list and exact recipe cost', () => {
  const recipe = withSize('100 ML', undefined, 200000);
  assert.equal(erp.validateRecipe(recipe), null);
  assert.deepEqual([...erp.recipeSizes(recipe)], ['TESTER', '10 ML', '30 ML', '50 ML', '100 ML']);
  const cost = erp.recipeCost(recipe, '100 ML');
  assert.equal(cost.liquid, 18660); assert.equal(cost.packaging, 13000, 'la bolsa va aparte: la que quedó guardada por tamaño no suma'); assert.equal(cost.total, 31660);
  assert.equal(sales.validateSale({ ...sale, items: [{ ...sale.items[0], size: '100 ML', unitCost: cost.total }] }), null);
  assert.throws(() => erp.recipeCost(erp.INITIAL_RECIPE, '100 ML'), /No hay costos cargados para 100 ML/);
});
test('size names must be whole millilitres: rejects text, zero, decimals and padding', () => {
  for (const size of ['abc', '0 ML', '05 ML', '10.5 ML', '100ML', '100 ml', '10000 ML', '', '-5 ML']) {
    assert.equal(sales.isSaleSize(size), false, size);
    assert.ok(sales.validateSale({ ...sale, items: [{ ...sale.items[0], size }] }), size);
  }
  for (const size of ['1 ML', '10 ML', '100 ML', '9999 ML']) assert.equal(sales.isSaleSize(size), true, size);
  assert.deepEqual([...sales.sortSizes(['100 ML', '10 ML', '5 ML', '30 ML', '10 ML'])], ['5 ML', '10 ML', '30 ML', '100 ML']);
});
test('recipe validation protects the store sizes, the packaging fields, the prices and the size limit', () => {
  const { '30 ML': _gone, ...withoutThirty } = erp.INITIAL_RECIPE.packaging;
  assert.match(erp.validateRecipe({ ...erp.INITIAL_RECIPE, packaging: withoutThirty }), /no se pueden quitar/);
  assert.match(erp.validateRecipe(withSize('cien')), /nombre inválido/);
  assert.ok(erp.validateRecipe(withSize('100 ML', { bottle: 1, box: 1, bag: 1, label: 1, largeLabel: 1 })), 'missing packaging field');
  assert.ok(erp.validateRecipe(withSize('100 ML', { bottle: NaN, box: 0, bag: 0, label: 0, largeLabel: 0, other: 0 })));
  assert.ok(erp.validateRecipe(withSize('100 ML', undefined, -5)));
  assert.ok(erp.validateRecipe(withSize('100 ML', undefined, 1.5)));
  assert.ok(erp.validateRecipe({ ...withSize('100 ML'), prices: { '999 ML': 1000 } }), 'price for an unknown size');
  const many = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`${(i + 1) * 100} ML`, erp.emptyPackaging()]));
  assert.match(erp.validateRecipe({ ...erp.INITIAL_RECIPE, packaging: { ...erp.INITIAL_RECIPE.packaging, ...many } }), /hasta 12/);
  assert.ok(erp.validateRecipe(null)); assert.ok(erp.validateRecipe({ ...erp.INITIAL_RECIPE, packaging: undefined }));
});
test('a size without packaging is flagged as incomplete until its costs are loaded', () => {
  assert.equal(erp.packagingMissing(withSize('100 ML', erp.emptyPackaging()), '100 ML'), true);
  assert.equal(erp.packagingMissing(withSize('100 ML'), '100 ML'), false);
  assert.equal(erp.packagingMissing(erp.INITIAL_RECIPE, '30 ML'), false);
});
test('changing to a created size takes its cost and suggested price; without a price it starts at zero', () => {
  const costs = { ...sales.INITIAL_COSTS, '100 ML': 31660 };
  const item = sale.items[0];
  const changed = sales.changeSaleSize(item, '100 ML', costs, { '30 ML': 70000, '100 ML': 200000 });
  assert.equal(changed.unitCost, 31660); assert.equal(changed.unitPrice, 200000);
  assert.equal(sales.changeSaleSize(item, '100 ML', costs, { '30 ML': 70000 }).unitPrice, 0);
});
test('a size removed from Costos stays editable in old sales but cannot be used in new lines', () => {
  const old = { ...sale, items: [{ ...sale.items[0], lineId: 'a', size: '100 ML', unitCost: 31660 }], collected: 102000 };
  const edited = { ...old, customer: 'Otro', items: [{ ...old.items[0], quantity: 3 }] };
  assert.equal(sales.enforceSaleCosts(edited, old, sales.INITIAL_COSTS, 1300).items[0].unitCost, 31660);
  assert.throws(() => sales.enforceSaleCosts({ ...old, items: [{ ...old.items[0], lineId: 'fresh' }] }, null, sales.INITIAL_COSTS, 1300), /ya no está disponible/);
});
test('web orders use the configured cost of their size and still reject unknown sizes', () => {
  const order = { id: 'o2', orderId: 'AURA-2', name: 'Cliente', phone: '', total: 70000, shippingCost: 0, paymentMethod: 'transferencia', paidAt: Date.parse('2026-10-04T12:00:00Z'), items: [{ code: 'A', name: 'Perfume', size: '30ml', quantity: 1, price: 70000 }] };
  assert.equal(sales.orderToSale(order, sales.INITIAL_COSTS, 1300).items[0].size, '30 ML');
  assert.throws(() => sales.orderToSale({ ...order, items: [{ ...order.items[0], size: '100ml' }] }, sales.INITIAL_COSTS, 1300), /no reconocida/);
  assert.equal(sales.orderToSale({ ...order, items: [{ ...order.items[0], size: '100ml' }] }, { ...sales.INITIAL_COSTS, '100 ML': 31660 }, 1300).items[0].unitCost, 31660);
});

// ---- Tester: presentación fija de Caja, sin cálculo por mililitro ----
test('tester is a fixed Caja size: sells at 6.000 with a 2.500 cost, sorts first and cannot be removed', () => {
  assert.equal(sales.isSaleSize('TESTER'), true);
  for (const size of ['tester', 'Tester', 'TESTER ML']) assert.equal(sales.isSaleSize(size), false, size);
  assert.equal(sales.INITIAL_COSTS.TESTER, 2500);
  assert.equal(erp.INITIAL_RECIPE.prices.TESTER, 6000);
  const cost = erp.recipeCost(erp.INITIAL_RECIPE, 'TESTER');
  assert.equal(cost.liquid, 0); assert.equal(cost.packaging, 2500); assert.equal(cost.total, 2500);
  assert.deepEqual([...erp.recipeSizes(erp.INITIAL_RECIPE)], ['TESTER', '10 ML', '30 ML', '50 ML']);
  const item = sales.changeSaleSize(sale.items[0], 'TESTER', sales.INITIAL_COSTS, { ...erp.INITIAL_RECIPE.prices, '10 ML': 30000 });
  assert.equal(item.unitPrice, 6000); assert.equal(item.unitCost, 2500);
  const testerSale = { ...sale, items: [item], discount: 0 };
  assert.equal(sales.validateSale({ ...testerSale, collected: sales.saleTotals(testerSale).total }), null);
  const { TESTER: _gone, ...withoutTester } = erp.INITIAL_RECIPE.packaging;
  assert.match(erp.validateRecipe({ ...erp.INITIAL_RECIPE, packaging: withoutTester }), /no se pueden quitar/);
  assert.equal(erp.validateRecipe(erp.INITIAL_RECIPE), null);
});
test('a recipe saved before the tester gets it with its initial cost and price, keeping the saved values', () => {
  const { TESTER: _gone, ...packaging } = erp.INITIAL_RECIPE.packaging;
  const old = { ...erp.INITIAL_RECIPE, packaging, prices: { '100 ML': 200000 } };
  const filled = erp.withFixedSizes(old);
  assert.equal(erp.recipeCost(filled, 'TESTER').total, 2500);
  assert.deepEqual({ ...filled.prices }, { TESTER: 6000, '100 ML': 200000 });
  const edited = { ...erp.INITIAL_RECIPE, packaging: { ...erp.INITIAL_RECIPE.packaging, TESTER: { ...erp.INITIAL_RECIPE.packaging.TESTER, other: 3000 } } };
  assert.equal(erp.withFixedSizes(edited), edited);
});

test('cash balance carries the final balance of each month into the next one', () => {
  const opening = { month: '2026-10', amount: 1000000 };
  assert.equal(erp.cashBalance(null, '2026-11', 0, 50000), null);
  assert.equal(erp.cashBalance(opening, '2026-09', 0, 50000), null);
  assert.deepEqual({ ...erp.cashBalance(opening, '2026-10', 0, -200000) }, { start: 1000000, end: 800000 });
  assert.deepEqual({ ...erp.cashBalance(opening, '2026-11', -200000, 300000) }, { start: 800000, end: 1100000 });
  assert.equal(erp.cashBalance(opening, '2026-11', null, 0), null);
  const flow = erp.cashFlowOf([sale, { ...sale, status: 'anulada' }], [expense, { ...expense, status: 'pendiente' }]);
  assert.equal(flow, erp.erpSummary([sale], [expense, { ...expense, status: 'pendiente' }]).cashFlow);
  assert.equal(erp.validateCashOpening({ month: '2026-13', amount: 1 }), 'Elegí el mes del saldo inicial.');
  assert.equal(erp.validateCashOpening({ month: '2026-10', amount: 1.5 }), 'El saldo debe ser un número entero.');
  assert.equal(erp.validateCashOpening({ month: '2026-10', amount: -5000 }), null);
});

// ---------------------------------------------------------------- ventas que se pagan otro día
const pendiente = { ...sale, status: 'pendiente', collected: 20000 };
test('markPaid registra el saldo como pago del día', () => {
  const paid = sales.markPaid(pendiente, '2026-11-05', 'Efectivo');
  assert.deepEqual([paid.status, paid.collected, paid.paidAmount, paid.paidAt, paid.paymentMethod], ['pagada', 102000, 82000, '2026-11-05', 'Efectivo']);
  assert.equal(sales.validateSale(paid), null);
  assert.equal(pendiente.status, 'pendiente', 'no modifica la venta original');
  const sinSaldo = sales.markPaid({ ...pendiente, collected: 102000 }, '2026-11-05', 'Efectivo');
  assert.deepEqual([sinSaldo.paidAt, sinSaldo.paidAmount], [null, 0]);
});
test('reopenSale devuelve la seña y borra el pago', () => {
  const reopened = sales.reopenSale(sales.markPaid(pendiente, '2026-11-05', 'Efectivo'));
  assert.deepEqual([reopened.status, reopened.collected, reopened.paidAt, reopened.paidAmount], ['pendiente', 20000, null, 0]);
  assert.equal(sales.validateSale(reopened), null);
});
test('validateSale: reglas de la venta pendiente y del pago', () => {
  assert.equal(sales.validateSale(sale), null, 'una venta de siempre, sin campos nuevos');
  assert.equal(sales.validateSale(pendiente), null);
  assert.equal(sales.validateSale({ ...pendiente, customer: '  ' }), 'Para dejarla pendiente, cargá el nombre de la clienta.');
  assert.match(sales.validateSale({ ...pendiente, paidAt: '2026-11-05', paidAmount: 1000 }), /pendiente/);
  const paid = sales.markPaid(pendiente, '2026-11-05', 'Efectivo');
  assert.equal(sales.validateSale({ ...paid, paidAt: '2026-10-03' }), 'La fecha del pago no puede ser anterior a la venta.');
  assert.match(sales.validateSale({ ...paid, paidAt: '2026-11-31' }), /fecha del pago/);
  assert.match(sales.validateSale({ ...paid, paidAmount: 102001 }), /monto del pago/);
  assert.match(sales.validateSale({ ...paid, paidAmount: 0 }), /monto del pago/);
  assert.match(sales.validateSale({ ...sale, paidAmount: 5000 }), /monto del pago/);
});
test('cashFlowOf reparte el cobro entre el mes de la venta y el del pago', () => {
  const paid = sales.markPaid(pendiente, '2026-11-05', 'Efectivo');
  assert.equal(erp.cashFlowOf([paid], []), 20000 - 10900 - 500, 'octubre: solo la seña');
  assert.equal(erp.cashFlowOf([], [], [paid]), 82000, 'noviembre: el pago');
});
test('una venta vendida y pagada el mismo mes cuenta una sola vez', () => {
  const paid = sales.markPaid({ ...pendiente, date: '2026-11-02' }, '2026-11-05', 'Efectivo');
  assert.equal(erp.cashFlowOf([paid], [], [paid]), 102000 - 10900 - 500);
  assert.equal(erp.erpSummary([paid], [], [paid]).collected, 102000);
});
test('una venta anulada no suma caja ni como venta ni como pago', () => {
  const anulada = { ...sales.markPaid(pendiente, '2026-11-05', 'Efectivo'), status: 'anulada' };
  assert.equal(erp.cashFlowOf([anulada], [], [anulada]), 0);
  assert.equal(erp.erpSummary([anulada], [], [anulada]).collected, 0);
});
test('erpSummary cuenta en Cobrado la seña del mes y los pagos recibidos en el mes', () => {
  const paid = sales.markPaid(pendiente, '2026-11-05', 'Efectivo');
  const octubre = erp.erpSummary([paid], []);
  assert.equal(octubre.collected, 20000);
  assert.equal(octubre.cashFlow, erp.cashFlowOf([paid], []));
  const noviembre = erp.erpSummary([], [], [paid]);
  assert.deepEqual([noviembre.collected, noviembre.cashFlow, noviembre.count, noviembre.revenue], [82000, 82000, 0, 0]);
});
test('daysSince cuenta los días desde la venta', () => {
  assert.equal(sales.daysSince('2026-11-28', '2026-12-10'), 12);
  assert.equal(sales.daysSince('2026-12-10', '2026-12-10'), 0);
});
test('saleToSave: el formulario registra el pago con su fecha y respeta la seña', () => {
  const paid = sales.saleToSave({ ...pendiente, status: 'pagada' }, pendiente, '2026-11-05');
  assert.deepEqual([paid.collected, paid.paidAmount, paid.paidAt], [102000, 82000, '2026-11-05']);
  const moved = sales.saleToSave({ ...paid, notes: 'corrijo' }, paid, '2026-11-07');
  assert.deepEqual([moved.collected, moved.paidAmount, moved.paidAt, moved.notes], [102000, 82000, '2026-11-07', 'corrijo']);
  const bigger = sales.saleToSave({ ...paid, items: [{ ...paid.items[0], quantity: 3 }] }, paid, '2026-11-05');
  assert.deepEqual([bigger.collected, bigger.paidAmount], [152000, 132000], 'la seña queda igual, el pago cubre el resto');
  const normal = sales.saleToSave({ ...sale, collected: 0 }, { ...sale, collected: 0 }, '2026-11-05');
  assert.deepEqual([normal.collected, normal.paidAt ?? null, normal.paidAmount ?? 0], [102000, null, 0], 'una venta pagada en el día no lleva fecha de pago');
  assert.equal(sales.saleToSave(pendiente, pendiente, '2026-11-05'), pendiente);
});
test('una venta pendiente tiene que tener saldo por cobrar', () => {
  assert.equal(sales.validateSale({ ...pendiente, collected: 102000 }), 'Una venta pendiente tiene que tener saldo por cobrar: corregí la seña.');
  assert.equal(sales.validateSale({ ...pendiente, collected: 101999 }), null);
});
test('la fecha del pago no puede ser futura', () => {
  const paid = sales.markPaid(pendiente, '2099-01-05', 'Efectivo');
  assert.equal(sales.validateSale(paid), 'La fecha del pago no puede ser futura.');
  assert.equal(sales.validateSale(sales.markPaid(pendiente, sales.paraguayDate(), 'Efectivo')), null, 'hoy vale');
});

// ---- Bolsa aparte: una por venta, no una por frasco ----
const bagged = { ...sale, items: [{ ...sale.items[0], quantity: 5 }], bags: 2, bagCost: 1300 };
test('the bag is charged per sale, not per bottle, and keeps the cost of its day', () => {
  const without = sales.saleTotals({ ...bagged, bags: 0 }); const t = sales.saleTotals(bagged);
  assert.equal(t.productCost, without.productCost + 2600); assert.equal(t.profit, without.profit - 2600); assert.equal(t.totalCost, without.totalCost + 2600);
  assert.equal(t.total, without.total, 'no cambia lo que paga la clienta');
  assert.equal(sales.saleTotals(sale).productCost, 2 * 17398, 'una venta de antes ya la tiene en el costo de cada frasco');
  const day = erp.erpSummary([bagged], []);
  assert.equal(day.productCost, t.productCost); assert.equal(day.cashFlow, erp.erpSummary([{ ...bagged, bags: 0 }], []).cashFlow, 'la compra de bolsas ya salió de la caja como gasto');
});
test('bags are whole numbers and always come with their cost', () => {
  const issue = (fields) => sales.validateSale({ ...bagged, collected: 262000, ...fields });
  assert.equal(sales.validateSale({ ...bagged, collected: sales.saleTotals(bagged).total }), null);
  const total = sales.saleTotals(bagged).total;
  for (const fields of [{ bags: 1.5 }, { bags: -1 }, { bags: 1001 }, { bags: '2' }, { bagCost: -1 }, { bagCost: 0.5 }, { bagCost: null }, { bags: null }]) assert.match(issue({ collected: total, ...fields }), /bolsas/);
  for (const fields of [{ bags: 0 }, { bags: null, bagCost: null }, { bags: undefined, bagCost: undefined }]) assert.equal(issue({ collected: total, ...fields }), null);
});
test('the server sets the bag cost: today\'s for a new sale, the original for a saved one', () => {
  const stored = { ...sales.INITIAL_COSTS, '30 ML': 17398 }; const fresh = { ...sale, bags: 2 };
  const check = (next, previous, bagCost = 1300) => { const r = sales.enforceSaleCosts(next, previous, stored, bagCost); return [r.bags, r.bagCost]; };
  assert.deepEqual(check({ ...fresh, bagCost: 1300 }, null), [2, 1300]);
  assert.throws(() => check({ ...fresh, bagCost: 1 }, null), /parametrizado cambió/);
  assert.deepEqual(check(sale, null), [1, 1300], 'un panel viejo no manda bolsas: cuenta una');
  const saved = { ...fresh, bagCost: 1200 };
  assert.deepEqual(check({ ...saved, bags: 3 }, saved), [3, 1200]); assert.throws(() => check({ ...saved, bagCost: 1300 }, saved), /histórico/);
  assert.deepEqual(check({ ...sale }, saved), [2, 1200], 'un panel viejo no le borra las bolsas');
  assert.deepEqual(check({ ...sale, bags: 4, bagCost: 1300 }, sale), [null, null], 'una venta de antes ya la tiene en cada frasco');
});
test('a web order leaves with one bag and the bag cost is part of Costos', () => {
  const order = { id: 'o1', orderId: 'AURA-1', name: 'Ana', phone: '', paymentMethod: 'Transferencia', total: 70000, items: [{ code: 'A', name: 'A', size: '30ml', quantity: 1, price: 70000 }] };
  const web = sales.orderToSale(order, sales.INITIAL_COSTS, 1300); assert.equal(web.bags, 1); assert.equal(web.bagCost, 1300);
  for (const bagCost of [undefined, -1, 1.5, NaN]) assert.match(erp.validateRecipe({ ...erp.INITIAL_RECIPE, bagCost }), /bolsa/);
  const { bagCost: _gone, ...old } = erp.INITIAL_RECIPE; assert.equal(erp.withFixedSizes(old).bagCost, 1300); assert.equal(erp.withFixedSizes({ ...old, bagCost: 900 }).bagCost, 900);
  const csv = sales.salesCsv([{ ...bagged, items: [...bagged.items, { ...sale.items[0] }] }]).split('\r\n');
  assert.match(csv[0], /"Bolsas";"Costo bolsas"$/); assert.match(csv[1], /"2";"2600"$/); assert.match(csv[2], /"";""$/);
});
