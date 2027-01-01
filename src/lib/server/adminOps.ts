// Operaciones del panel que antes eran transacciones de Firestore. Se ejecutan en el servidor,
// dentro de una transacción de Postgres con bloqueo de filas (`for update`) y un bloqueo por
// operación (advisory lock) para serializar las que tocan lo mismo: misma semántica que
// runTransaction, con la lógica de negocio de siempre (validateSale, orderToSale, etc.).
import type { PoolClient } from 'pg';
import type { Order } from '../../types';
import { giftCardEntries, isGiftCard, newGiftCard, orderAmounts, validateGiftCardUse } from '../giftCards';
import { INITIAL_COSTS, enforceSaleCosts, orderToSale, paraguayDate, saleTotals, validateSale, type Sale, type SaleSize } from '../sales';
import { INITIAL_RECIPE, recipeCost, recipeSizes, validateCashOpening, validateExpense, validateRecipe, type CashOpening, type CostRecipe, type Expense } from '../erp';
import type { ImportRow } from '../erpImport';
import { BAG_CODE, MAX_STOCK_MOVES, SUPPLY_CODE, bottleSize, saleStock, stockCode, stockIssue, stockLabel, validateStockMove, type StockMove, type StockMoveView } from '../stock';
import { giftCardFromRow, orderFromRow, saleFromRow, snakeifyObject, stockMoveFromRow, type Row } from '../supabaseMap';
import { readStock } from './stockLevels';

const JSON_COLUMNS = new Set(['items', 'costs', 'recipe', 'invoice', 'pagopar_payment']);
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

function dbValue(column: string, value: unknown) {
  if (value === undefined) return null;
  return JSON_COLUMNS.has(column) && value !== null ? JSON.stringify(value) : value;
}

/** insert con las columnas dadas (los nombres de tabla y columna son constantes del código, no de la entrada). */
async function insertRow(client: PoolClient, table: string, row: Row, suffix = ''): Promise<number> {
  const cols = Object.keys(row);
  const text = `insert into public.${table} (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ${suffix}`;
  const result = await client.query(text, cols.map((c) => dbValue(c, row[c])));
  return result.rowCount ?? 0;
}

async function updateRow(client: PoolClient, table: string, keyColumn: string, key: string, fields: Row, touch = false): Promise<void> {
  const cols = Object.keys(fields);
  const sets = cols.map((c, i) => `"${c}" = $${i + 1}`);
  if (touch) sets.push('updated_at = now()');
  if (!sets.length) return;
  await client.query(`update public.${table} set ${sets.join(', ')} where "${keyColumn}" = $${cols.length + 1}`, [...cols.map((c) => dbValue(c, fields[c])), key]);
}

async function lock(client: PoolClient, name: string) {
  await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [name]);
}

/** Costo de cada presentación y de una bolsa, como están en Costos. */
async function costsFor(client: PoolClient): Promise<{ costs: Record<SaleSize, number>; bagCost: number }> {
  const { rows } = await client.query("select costs, recipe->'bagCost' as bag_cost from public.sales_config where id = $1", ['costs']);
  return {
    costs: { ...INITIAL_COSTS, ...((rows[0]?.costs as Partial<Record<SaleSize, number>>) || {}) },
    bagCost: Number(rows[0]?.bag_cost ?? INITIAL_RECIPE.bagCost),
  };
}

/**
 * Impide guardar una venta que dejaría un código sin stock. El bloqueo se toma antes de leer y dura hasta
 * terminar la transacción: dos cuentas que venden a la vez el último frasco no pasan las dos.
 */
async function requireStock(client: PoolClient, sale: Sale, previous: Sale | null) {
  if (sale.status === 'anulada') return;
  await lock(client, 'stock');
  if (!(await client.query('select 1 from public.stock_moves where code !~ $1 limit 1', [SUPPLY_CODE.source])).rowCount) return; // todavía no se usa el stock de perfumes
  const { moves, sales } = await readStock(client, sale.items.map((item) => item.code));
  const issue = stockIssue(saleStock({ sale, previous, moves, sales }).filter((line) => line.short));
  if (issue) throw new Error(issue);
}

/** Una venta anulada que se reactiva vuelve a salir del stock: cuenta desde ahora, como si se cargara de nuevo. */
async function countFromNow(client: PoolClient, saleId: string) {
  await client.query('update public.sales set created_at = now() where id = $1', [saleId]);
}

function saleToRow(sale: Sale): Row {
  return {
    date: sale.date, customer: sale.customer, phone: sale.phone, channel: sale.channel, payment_method: sale.paymentMethod,
    status: sale.status, items: sale.items, discount: sale.discount, delivery_charged: sale.deliveryCharged,
    delivery_actual: sale.deliveryActual, other_costs: sale.otherCosts, bags: sale.bags ?? null, bag_cost: sale.bagCost ?? null, collected: sale.collected, paid_at: sale.paidAt ?? null, paid_amount: sale.paidAmount ?? 0, notes: sale.notes,
    source_order_id: sale.sourceOrderId ?? null, source_order_code: sale.sourceOrderCode ?? null,
  };
}

function expenseToRow(e: Expense): Row {
  return {
    date: e.date, type: e.type, category: e.category, description: e.description, payee: e.payee, amount: e.amount,
    payment_method: e.paymentMethod, status: e.status, notes: e.notes,
  };
}

/** Solo estos datos de cobro puede cambiar el panel al confirmar un pedido. */
function paymentColumns(fields: Partial<Order> = {}): Row {
  const out: Row = {};
  if (fields.paidAt !== undefined) out.paidAt = fields.paidAt;
  if (fields.receiptUrl !== undefined) out.receiptUrl = fields.receiptUrl;
  return snakeifyObject(out);
}

/** Confirma y registra en una sola transacción. El ID del pedido evita duplicados. */
export async function confirmOrderAndRecordSale(client: PoolClient, input: { orderId: string; paymentFields?: Partial<Order>; requireConfirmed?: boolean }) {
  const { orderId, paymentFields = {}, requireConfirmed = false } = input;
  if (!SAFE_ID.test(orderId)) throw new Error('Pedido inválido.');
  await lock(client, `order:${orderId}`);
  const orderRow = (await client.query('select * from public.orders where id = $1 for update', [orderId])).rows[0];
  if (!orderRow) throw new Error('El pedido ya no existe.');
  const merged = { ...orderFromRow(orderRow), ...paymentFields, id: orderId } as Order;
  if (paymentFields.status !== undefined && paymentFields.status !== 'confirmado') throw new Error('Estado inválido.');
  if (requireConfirmed && merged.status !== 'confirmado') throw new Error('El pedido debe estar confirmado antes de registrarlo.');
  if (merged.status === 'cancelado' && !requireConfirmed) throw new Error('Reabrí el pedido antes de confirmar la venta.');

  const saleId = `web_${orderId}`;
  const saleRow = (await client.query('select * from public.sales where id = $1 for update', [saleId])).rows[0];
  const { costs, bagCost } = await costsFor(client);
  const entries = giftCardEntries(merged);
  const cards: (Row | undefined)[] = [];
  for (const entry of entries) cards.push((await client.query('select * from public.gift_cards where id = $1 for update', [entry.id])).rows[0]);
  const claim = entries.length
    ? (await client.query('select * from public.gift_card_payments where order_code = $1 for update', [merged.orderId])).rows[0]
    : undefined;
  if (claim && claim.order_id !== orderId) throw new Error('Este pago ya tiene Gift Cards emitidas en otro registro.');
  if (entries.length) {
    const amounts = orderAmounts(merged.items, merged.discountPercent || 0);
    if (amounts.total !== merged.total || amounts.discountAmount !== merged.discountAmount || amounts.subtotal !== merged.subtotal) {
      throw new Error('El importe del pedido no coincide. Revisalo antes de emitir la Gift Card.');
    }
  }

  const hasMerchandise = merged.items.some((item) => !isGiftCard(item));
  if (hasMerchandise && !saleRow) {
    const sale = orderToSale(merged, costs, bagCost);
    const error = validateSale(sale);
    if (error) throw new Error(error);
    await requireStock(client, sale, null);
    await insertRow(client, 'sales', { id: saleId, ...saleToRow(sale) });
  }
  if (saleRow && saleRow.status === 'anulada') {
    if (requireConfirmed) throw new Error('La venta de este pedido está anulada. Revisala en Caja antes de volver a registrarla.');
    const existing = saleFromRow(saleRow);
    const date = paraguayDate();
    await requireStock(client, { ...existing, status: 'pagada', date }, existing);
    await updateRow(client, 'sales', 'id', saleId, { status: 'pagada', date, collected: saleTotals(existing).total }, true);
    await countFromNow(client, saleId);
  }

  const activatedAt = Date.now();
  if (entries.length && !claim) {
    await insertRow(client, 'gift_card_payments', { order_code: merged.orderId, order_id: orderId, amount: merged.total, activated_at: activatedAt });
  }
  for (let index = 0; index < entries.length; index++) {
    if (!cards[index]) {
      await insertRow(client, 'gift_cards', { id: entries[index].id, ...snakeifyObject(newGiftCard(merged, entries[index], activatedAt) as unknown as Row) });
    } else if (cards[index]!.status === 'anulada') {
      throw new Error('Este pedido tiene una Gift Card anulada. No se puede reactivar desde Pedidos.');
    }
  }
  if (!requireConfirmed) await updateRow(client, 'orders', 'id', orderId, { ...paymentColumns(paymentFields), status: 'confirmado' });
  return hasMerchandise ? !saleRow : entries.some((_, i) => !cards[i]);
}

/** Conserva la venta en el historial cuando se cancela el pedido. */
export async function cancelOrderAndSale(client: PoolClient, input: { orderId: string }) {
  const { orderId } = input;
  if (!SAFE_ID.test(orderId)) throw new Error('Pedido inválido.');
  await lock(client, `order:${orderId}`);
  const orderRow = (await client.query('select * from public.orders where id = $1 for update', [orderId])).rows[0];
  if (!orderRow) throw new Error('El pedido no existe.');
  const saleId = `web_${orderId}`;
  const sale = (await client.query('select id from public.sales where id = $1 for update', [saleId])).rows[0];
  const entries = giftCardEntries(orderFromRow(orderRow));
  const cards: (Row | undefined)[] = [];
  for (const entry of entries) cards.push((await client.query('select * from public.gift_cards where id = $1 for update', [entry.id])).rows[0]);
  if (cards.some((card) => card && Number(card.balance) !== Number(card.amount))) {
    throw new Error('Una Gift Card ya fue utilizada. Revisá el canje antes de anular el pedido.');
  }
  for (let i = 0; i < entries.length; i++) if (cards[i]) await updateRow(client, 'gift_cards', 'id', entries[i].id, { status: 'anulada' });
  await updateRow(client, 'orders', 'id', orderId, { status: 'cancelado' });
  if (sale) await updateRow(client, 'sales', 'id', saleId, { status: 'anulada' }, true);
}

/** Canje atómico y trazable; reintentar la misma operación no vuelve a descontar. */
export async function redeemGiftCard(client: PoolClient, input: { id: string; amount: number; reference: string; operationId: string }) {
  const { id, amount, operationId } = input;
  const reference = String(input.reference ?? '').trim();
  if (!reference || String(input.reference).length > 200) throw new Error('Indicá la venta o pedido al que corresponde el canje.');
  if (!SAFE_ID.test(id) || !/^[A-Za-z0-9_-]{8,100}$/.test(operationId)) throw new Error('Canje inválido.');
  await lock(client, `gift:${id}`);
  const previous = (await client.query('select * from public.gift_card_redemptions where id = $1 for update', [operationId])).rows[0];
  if (previous) {
    const same = previous.gift_card_id === id && Number(previous.amount) === amount && previous.reference === reference;
    if (!same) throw new Error('Ese identificador de canje ya fue utilizado.');
    return;
  }
  const cardRow = (await client.query('select * from public.gift_cards where id = $1 for update', [id])).rows[0];
  if (!cardRow) throw new Error('No encontramos la Gift Card.');
  const card = giftCardFromRow(cardRow);
  const error = validateGiftCardUse(card, amount);
  if (error) throw new Error(error);
  const balance = card.balance - amount;
  await insertRow(client, 'gift_card_redemptions', { id: operationId, gift_card_id: id, amount, balance_before: card.balance, balance_after: balance, reference });
  await updateRow(client, 'gift_cards', 'id', id, { balance, status: balance === 0 ? 'agotada' : 'activa', last_redemption_id: operationId });
}

/** `updatedAt` llega como el texto que devolvió la base; se compara en SQL para no perder microsegundos. */
async function sameVersion(client: PoolClient, table: 'sales' | 'expenses', id: string, updatedAt: unknown): Promise<{ exists: boolean; same: boolean; row?: Row }> {
  const stamp = typeof updatedAt === 'string' && updatedAt ? updatedAt : null;
  const result = await client.query(`select *, (updated_at = $2::timestamptz) as __same from public.${table} where id = $1 for update`, [id, stamp]);
  const row = result.rows[0] as (Row & { __same?: boolean }) | undefined;
  return { exists: Boolean(row), same: Boolean(row?.__same), row };
}

export async function saveSale(client: PoolClient, input: { sale: Sale }) {
  const { sale } = input;
  if (!sale || !SAFE_ID.test(String(sale.id))) throw new Error('Venta inválida.');
  const error = validateSale(sale);
  if (error) throw new Error(error);
  await lock(client, `sale:${sale.id}`);
  const previous = await sameVersion(client, 'sales', sale.id, sale.updatedAt);
  if (previous.exists && !previous.same) throw new Error('Esta venta cambió en otra ventana. Cerrá el formulario y volvé a abrirla para editar.');
  if (!previous.exists && sale.updatedAt) throw new Error('Esta venta se borró en otra ventana. Cerrá el formulario.');
  if (!previous.exists && sale.sourceOrderId) throw new Error('Registrá el pedido web desde la bandeja de pedidos confirmados.');
  const prevSale = previous.row ? saleFromRow(previous.row) : null;
  const { costs, bagCost } = await costsFor(client);
  const protectedSale = enforceSaleCosts(sale, prevSale, costs, bagCost);
  if (prevSale && (prevSale.sourceOrderId ?? undefined) !== (sale.sourceOrderId ?? undefined)) throw new Error('No se puede cambiar el pedido vinculado.');
  await requireStock(client, protectedSale, prevSale);
  const row = saleToRow(protectedSale);
  if (previous.exists) await updateRow(client, 'sales', 'id', sale.id, row, true);
  else await insertRow(client, 'sales', { id: sale.id, ...row });
  if (prevSale?.status === 'anulada' && sale.status !== 'anulada') await countFromNow(client, sale.id);
}

export async function saveExpense(client: PoolClient, input: { expense: Expense }) {
  const { expense } = input;
  if (!expense || !SAFE_ID.test(String(expense.id))) throw new Error('Gasto inválido.');
  const error = validateExpense(expense);
  if (error) throw new Error(error);
  await lock(client, `expense:${expense.id}`);
  const previous = await sameVersion(client, 'expenses', expense.id, expense.updatedAt);
  if (previous.exists && !previous.same) throw new Error('El gasto cambió en otra ventana. Volvé a abrirlo para editar.');
  if (!previous.exists && expense.updatedAt) throw new Error('Este gasto se borró en otra ventana. Cerrá el formulario.');
  const row = expenseToRow(expense);
  if (previous.exists) await updateRow(client, 'expenses', 'id', expense.id, row, true);
  else await insertRow(client, 'expenses', { id: expense.id, ...row });
}

/** Copia de cómo estaba algo antes de borrarlo o corregirlo, con la cuenta que lo hizo. El panel no la muestra. */
async function keepCopy(client: PoolClient, entity: 'venta' | 'gasto' | 'stock', action: 'borrar' | 'editar', table: 'sales' | 'expenses' | 'stock_moves', id: string, actor?: string) {
  if (!actor) throw new Error('No se pudo identificar la cuenta. Volvé a iniciar sesión.');
  await client.query(
    `insert into public.erp_history (entity, action, record_id, before, changed_by) select $1, $2, r.id, to_jsonb(r), $3 from public.${table} r where r.id = $4`,
    [entity, action, actor, id],
  );
}

interface DeleteInput { id: string; updatedAt?: unknown }

/** Repetir el borrado no falla: puede haberse perdido la respuesta. */
export async function deleteSale(client: PoolClient, input: DeleteInput, actor?: string) {
  const { id, updatedAt } = input;
  if (typeof id !== 'string' || !SAFE_ID.test(id)) throw new Error('Venta inválida.');
  await lock(client, `sale:${id}`);
  const { exists, same, row } = await sameVersion(client, 'sales', id, updatedAt);
  if (!exists) return;
  if (!same) throw new Error('Esta venta cambió en otra ventana. Revisala antes de borrarla.');
  if (row!.source_order_id) {
    const order = (await client.query('select order_id, status from public.orders where id = $1', [row!.source_order_id])).rows[0];
    if (order && order.status !== 'cancelado') throw new Error(`Esta venta es del pedido web ${order.order_id}. Primero cancelalo en Pedidos y después borrala.`);
  }
  await keepCopy(client, 'venta', 'borrar', 'sales', id, actor);
  await client.query('delete from public.sales where id = $1', [id]);
}

export async function deleteExpense(client: PoolClient, input: DeleteInput, actor?: string) {
  const { id, updatedAt } = input;
  if (typeof id !== 'string' || !SAFE_ID.test(id)) throw new Error('Gasto inválido.');
  await lock(client, `expense:${id}`);
  const { exists, same } = await sameVersion(client, 'expenses', id, updatedAt);
  if (!exists) return;
  if (!same) throw new Error('El gasto cambió en otra ventana. Revisalo antes de borrarlo.');
  await keepCopy(client, 'gasto', 'borrar', 'expenses', id, actor);
  await client.query('delete from public.expenses where id = $1', [id]);
}

export async function saveCostRecipe(client: PoolClient, input: { recipe: CostRecipe }) {
  const { recipe } = input;
  const error = validateRecipe(recipe);
  if (error) throw new Error(error);
  const costs = Object.fromEntries(recipeSizes(recipe).map((size) => [size, recipeCost(recipe, size).total]));
  await insertRow(client, 'sales_config', { id: 'costs', costs, recipe },
    'on conflict (id) do update set costs = excluded.costs, recipe = excluded.recipe, updated_at = now()');
}

/** Saldo inicial de caja (o null para quitarlo). Se guarda en sales_config, fila 'saldo-inicial', columna costs. */
export async function saveCashOpening(client: PoolClient, input: { opening: CashOpening | null }) {
  const { opening } = input;
  if (opening === null) { await client.query("delete from public.sales_config where id = 'saldo-inicial'"); return; }
  const error = validateCashOpening(opening);
  if (error) throw new Error(error);
  await insertRow(client, 'sales_config', { id: 'saldo-inicial', costs: { month: opening.month, amount: opening.amount } },
    'on conflict (id) do update set costs = excluded.costs, updated_at = now()');
}

/**
 * Conteos, entradas y salidas de stock. La hora la pone la base: define qué ventas son posteriores al conteo.
 * Un conteo se fecha en el momento en que se anotó cada código, no cuando se guardó la lista entera.
 * Repetir el mismo envío no duplica (mismo id); repetirlo con otros datos avisa.
 */
export async function saveStockMoves(client: PoolClient, input: { moves: StockMove[] }) {
  const { moves } = input;
  if (!Array.isArray(moves) || !moves.length || moves.length > MAX_STOCK_MOVES) throw new Error(`Cargá entre 1 y ${MAX_STOCK_MOVES} códigos por vez.`);
  const codes = new Set<string>(); const ids = new Set<string>();
  for (const move of moves) {
    const error = validateStockMove(move);
    if (error) throw new Error(error);
    const code = stockCode(move.code);
    if (codes.has(code)) throw new Error(`El código ${code} está repetido.`);
    if (ids.has(move.id)) throw new Error('Hay un movimiento repetido en el envío.');
    codes.add(code); ids.add(move.id);
  }
  await lock(client, 'stock'); // no se cruza con una venta que está controlando el stock
  const known = await client.query(
    'select upper(trim(code)) as code from public.products where upper(trim(code)) = any($1) union select code from public.stock_moves where code = any($1)',
    [[...codes]],
  );
  const found = new Set(known.rows.map((row) => String(row.code)));
  if ([...codes].some((code) => code !== BAG_CODE && code.startsWith('BOLSA-'))) throw new Error('Las bolsas ahora van aparte, en un solo stock para todos los tamaños. Actualizá el panel y cargalas en «Bolsas».');
  const { costs } = await costsFor(client); // una botella vale si su presentación está en Costos
  const unknown = [...codes].filter((code) => code !== BAG_CODE && !found.has(code) && !Object.hasOwn(costs, bottleSize(code) ?? ''));
  if (unknown.length) throw new Error(`No encontramos ${unknown.slice(0, 5).map(stockLabel).join(', ')} en el catálogo.`);
  let created = 0;
  for (const move of moves) {
    const values = [move.id, stockCode(move.code), move.kind, move.ml, move.notes.trim()];
    const inserted = await client.query(
      `insert into public.stock_moves (id, code, kind, ml, notes, created_at)
       values ($1, $2, $3, $4, $5, now() - $6::int * interval '1 millisecond') on conflict (id) do nothing`,
      [...values, move.kind === 'conteo' ? move.ageMs ?? 0 : 0],
    );
    if (inserted.rowCount) { created += 1; continue; }
    const same = await client.query('select 1 from public.stock_moves where id = $1 and code = $2 and kind = $3 and ml = $4 and notes = $5', values);
    if (!same.rowCount) throw new Error('Ese movimiento ya se guardó con otros datos. Cerrá el formulario y revisá el stock.');
  }
  return { created };
}

/** El movimiento como está guardado, bloqueado. Falla si no es el que se veía en pantalla; null si ya no existe. */
async function lockedMove(client: PoolClient, id: string, was: StockMoveView): Promise<StockMove | null> {
  if (typeof id !== 'string' || !SAFE_ID.test(id)) throw new Error('Movimiento de stock inválido.');
  await lock(client, 'stock'); // no se cruza con una venta que está controlando el stock
  const row = (await client.query('select * from public.stock_moves where id = $1 for update', [id])).rows[0];
  if (!row) return null;
  const move = stockMoveFromRow(row);
  if (move.kind !== was?.kind || move.ml !== was?.ml || move.notes !== was?.notes) throw new Error('Este movimiento cambió en otra ventana. Revisalo de nuevo.');
  return move;
}

/** Corrige los mililitros, la nota o si fue entrada o salida. Conserva el código y la hora: definen qué ventas descuentan. */
export async function editStockMove(client: PoolClient, input: StockMoveView & { id: string; was: StockMoveView }, actor?: string) {
  const { id, was, kind, ml } = input;
  const move = await lockedMove(client, id, was);
  if (!move) throw new Error('Este movimiento se borró en otra ventana.');
  if ((kind === 'conteo') !== (move.kind === 'conteo')) throw new Error('Un conteo no se puede pasar a entrada o salida. Borralo y cargá el movimiento.');
  const notes = String(input.notes ?? '').trim();
  const error = validateStockMove({ id, code: move.code, kind, ml, notes });
  if (error) throw new Error(error);
  await keepCopy(client, 'stock', 'editar', 'stock_moves', id, actor);
  await client.query('update public.stock_moves set kind = $1, ml = $2, notes = $3 where id = $4', [kind, ml, notes, id]);
}

export async function deleteStockMove(client: PoolClient, input: { id: string; was: StockMoveView }, actor?: string) {
  if (!(await lockedMove(client, input.id, input.was))) return;
  await keepCopy(client, 'stock', 'borrar', 'stock_moves', input.id, actor);
  await client.query('delete from public.stock_moves where id = $1', [input.id]);
}

/** Importación reanudable: crea solamente IDs de origen nuevos, nunca pisa una venta editada ni trae de vuelta lo borrado. */
export async function importLedger(client: PoolClient, input: { rows: ImportRow[] }) {
  const { rows } = input;
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) throw new Error('Seleccioná entre 1 y 200 registros por tanda.');
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row.record || row.errors?.length || row.record.id !== row.key || !/^sheet_[\w-]+_\d+_\d+_(sale|0|5|10)$/.test(row.key) || keys.has(row.key) || !['sale', 'expense'].includes(row.kind)) {
      throw new Error('Hay filas sin resolver o repetidas.');
    }
    keys.add(row.key);
    const error = row.kind === 'sale' ? validateSale(row.record as Sale) : validateExpense(row.record as Expense);
    if (error) throw new Error(error);
  }
  const deleted = new Set((await client.query("select record_id from public.erp_history where action = 'borrar' and record_id = any($1)", [[...keys]])).rows.map((row) => String(row.record_id)));
  let created = 0;
  for (const row of rows) {
    if (deleted.has(row.key)) continue;
    const record = row.record as Sale & Expense;
    const fields = row.kind === 'sale' ? saleToRow(record) : expenseToRow(record);
    created += await insertRow(client, row.kind === 'sale' ? 'sales' : 'expenses', { id: row.key, ...fields }, 'on conflict (id) do nothing');
  }
  return { created, skipped: rows.length - created };
}

export const ADMIN_OPERATIONS = {
  'confirm-order': confirmOrderAndRecordSale,
  'cancel-order': cancelOrderAndSale,
  'redeem-gift-card': redeemGiftCard,
  'save-sale': saveSale,
  'save-expense': saveExpense,
  'delete-sale': deleteSale,
  'delete-expense': deleteExpense,
  'cost-recipe': saveCostRecipe,
  'cash-opening': saveCashOpening,
  'import-ledger': importLedger,
  'stock-moves': saveStockMoves,
  'edit-stock-move': editStockMove,
  'delete-stock-move': deleteStockMove,
} as const;

export type AdminOperation = keyof typeof ADMIN_OPERATIONS;
