import { adminCall } from './adminApi';
import { getSupabase, toError, watch } from './supabase';
import { expenseFromRow, saleFromRow, stockMoveFromRow, type Row } from './supabaseMap';
import type { Order } from '../types';
import { INITIAL_COSTS, paraguayDate, validateSale, type Sale, type SaleSize } from './sales';
import { INITIAL_RECIPE, cashFlowOf, validateCashOpening, validateRecipe, withFixedSizes, validateExpense, type CashOpening, type CostRecipe, type Expense } from './erp';
import type { ImportRow } from './erpImport';
import { salesSince, validateStockMove, type StockMove, type StockMoveView, type StockSale } from './stock';

export async function loadImportSnapshot() {
  const [sb, { parseSnapshot }] = await Promise.all([getSupabase(), import('./erpImport')]);
  const { data, error } = await sb.from('erp_imports').select('contents').eq('id', 'aura-caja').maybeSingle();
  if (error) throw toError(error);
  return data ? parseSnapshot(String(data.contents)) : null;
}

/** Importación reanudable: crea solamente IDs de origen nuevos y nunca pisa una venta editada. */
export async function importLedger(rows: ImportRow[], onProgress?: (done: number) => void) {
  if (!rows.length || rows.length > 10000) throw new Error('Seleccioná entre 1 y 10.000 registros.');
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row.record || row.errors.length || row.record.id !== row.key || !/^sheet_[\w-]+_\d+_\d+_(sale|0|5|10)$/.test(row.key) || keys.has(row.key) || !['sale', 'expense'].includes(row.kind)) throw new Error('Hay filas sin resolver o repetidas.');
    keys.add(row.key);
    const error = row.kind === 'sale' ? validateSale(row.record as Sale) : validateExpense(row.record as Expense);
    if (error) throw new Error(error);
  }
  let created = 0;
  let skipped = 0;
  const CHUNK = 100;
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK);
    const result = await adminCall<{ created: number; skipped: number }>('import-ledger', { rows: chunk });
    created += result.created;
    skipped += result.skipped;
    onProgress?.(Math.min(start + chunk.length, rows.length));
  }
  return { created, skipped };
}

export async function subscribeSales(from: string, to: string, callback: (sales: Sale[]) => void, onError: (error: Error) => void) {
  return watch<Row[]>(
    ['sales'],
    (sb) => sb.from('sales').select('*').gte('date', from).lte('date', to).order('date', { ascending: false }),
    (rows) => callback(rows.map(saleFromRow)),
    onError,
  );
}

/** Ventas que quedaron pendientes de pago, de cualquier mes (las más viejas primero). */
export async function subscribePendingSales(callback: (sales: Sale[]) => void, onError: (error: Error) => void) {
  return watch<Row[]>(
    ['sales'],
    (sb) => sb.from('sales').select('*').eq('status', 'pendiente').order('date', { ascending: true }),
    (rows) => callback(rows.map(saleFromRow)),
    onError,
  );
}

/** Ventas de otros meses (o del mismo) que se pagaron entre `from` y `to`: ese cobro cuenta en este período. */
export async function subscribeSalePayments(from: string, to: string, callback: (sales: Sale[]) => void, onError: (error: Error) => void) {
  return watch<Row[]>(
    ['sales'],
    (sb) => sb.from('sales').select('*').gte('paid_at', from).lte('paid_at', to).neq('status', 'anulada').order('paid_at', { ascending: false }),
    (rows) => callback(rows.map(saleFromRow)),
    onError,
  );
}

/** Costos y receta viven en el mismo documento: una sola lectura y suscripción. */
export async function subscribeSaleConfiguration(
  callback: (config: { costs: Record<SaleSize, number>; recipe: CostRecipe }) => void,
  onError: (error: Error) => void,
) {
  return watch<Row | null>(
    ['sales_config'],
    (sb) => sb.from('sales_config').select('costs,recipe').eq('id', 'costs').maybeSingle(),
    (row) => callback({
      costs: { ...INITIAL_COSTS, ...((row?.costs as Partial<Record<SaleSize, number>>) || {}) },
      recipe: withFixedSizes((row?.recipe as CostRecipe) || INITIAL_RECIPE),
    }),
    onError,
  );
}

export async function saveCostRecipe(recipe: CostRecipe) {
  const error = validateRecipe(recipe);
  if (error) throw new Error(error);
  await adminCall('cost-recipe', { recipe });
}

/** Saldo inicial de caja: fila 'saldo-inicial' de sales_config, guardado en la columna costs como { month, amount }. */
export async function subscribeCashOpening(callback: (opening: CashOpening | null) => void, onError: (error: Error) => void) {
  return watch<Row | null>(
    ['sales_config'],
    (sb) => sb.from('sales_config').select('costs').eq('id', 'saldo-inicial').maybeSingle(),
    (row) => {
      const value = row?.costs as CashOpening | null | undefined;
      callback(value && !validateCashOpening(value) ? { month: value.month, amount: value.amount } : null);
    },
    onError,
  );
}

export async function saveCashOpening(opening: CashOpening | null) {
  if (opening) { const error = validateCashOpening(opening); if (error) throw new Error(error); }
  await adminCall('cash-opening', { opening });
}

const PAGE = 1000;
/** Lee todas las filas por páginas: Supabase devuelve hasta 1000 por consulta. */
async function allRows<T>(query: (start: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>) {
  const rows: T[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await query(start);
    if (error) throw toError(error);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
}

/** Flujo de caja acumulado entre dos fechas (inclusive). */
export async function subscribeCashFlow(from: string, to: string, callback: (flow: number) => void, onError: (error: Error) => void) {
  return watch<number>(
    ['sales', 'expenses'],
    async (sb) => {
      const [sales, expenses, payments] = await Promise.all([
        allRows<Row>((start) => sb.from('sales').select('id,status,collected,delivery_actual,other_costs,paid_amount').gte('date', from).lte('date', to).order('id').range(start, start + PAGE - 1)),
        allRows<Row>((start) => sb.from('expenses').select('id,status,amount').gte('date', from).lte('date', to).order('id').range(start, start + PAGE - 1)),
        allRows<Row>((start) => sb.from('sales').select('id,status,paid_amount').gte('paid_at', from).lte('paid_at', to).order('id').range(start, start + PAGE - 1)),
      ]);
      const flow = cashFlowOf(
        sales.map((s) => ({ status: String(s.status) as Sale['status'], collected: Number(s.collected) || 0, deliveryActual: Number(s.delivery_actual) || 0, otherCosts: Number(s.other_costs) || 0, paidAmount: Number(s.paid_amount) || 0 })),
        expenses.map((e) => ({ status: String(e.status) as Expense['status'], amount: Number(e.amount) || 0 })),
        payments.map((s) => ({ status: String(s.status) as Sale['status'], paidAmount: Number(s.paid_amount) || 0 })),
      );
      return { data: flow, error: null };
    },
    callback,
    onError,
  );
}

export async function subscribeExpenses(from: string, to: string, callback: (expenses: Expense[]) => void, onError: (error: Error) => void) {
  return watch<Row[]>(
    ['expenses'],
    (sb) => sb.from('expenses').select('*').gte('date', from).lte('date', to).order('date', { ascending: false }),
    (rows) => callback(rows.map(expenseFromRow)),
    onError,
  );
}

export async function saveExpense(expense: Expense) {
  const error = validateExpense(expense);
  if (error) throw new Error(error);
  await adminCall('save-expense', { expense });
}

export async function saveSale(sale: Sale) {
  const error = validateSale(sale);
  if (error) throw new Error(error);
  await adminCall('save-sale', { sale });
}

/** Borra solo la versión que se está viendo: si otra persona la cambió, el servidor avisa. Queda una copia interna. */
export async function deleteSale(sale: Sale) {
  await adminCall('delete-sale', { id: sale.id, updatedAt: sale.updatedAt });
}

export async function deleteExpense(expense: Expense) {
  await adminCall('delete-expense', { id: expense.id, updatedAt: expense.updatedAt });
}

/** Movimientos de stock y las ventas desde la base vigente, y al menos las de los últimos 30 días: con eso `stockRows` calcula lo que queda y `lowStock` lo que hay que reponer. */
export async function subscribeStock(callback: (stock: { moves: StockMove[]; sales: StockSale[] }) => void, onError: (error: Error) => void) {
  return watch<{ moves: StockMove[]; sales: StockSale[] }>(
    ['stock_moves', 'sales'],
    async (sb) => {
      const moves = (await allRows<Row>((start) => sb.from('stock_moves').select('*').order('created_at').order('id').range(start, start + PAGE - 1))).map(stockMoveFromRow);
      const since = salesSince(moves, paraguayDate());
      const sales = since ? await allRows<Row>((start) => sb.from('sales').select('id,date,status,items,bags,created_at')
        .gte('date', since).order('id').range(start, start + PAGE - 1)) : [];
      return { data: { moves, sales: sales.map(saleFromRow) }, error: null };
    },
    callback,
    onError,
  );
}

export async function saveStockMoves(moves: StockMove[]) {
  for (const move of moves) { const error = validateStockMove(move); if (error) throw new Error(error); }
  await adminCall('stock-moves', { moves });
}

const moveView = ({ kind, ml, notes }: StockMoveView): StockMoveView => ({ kind, ml, notes });

export async function editStockMove(move: StockMove, changes: StockMoveView) {
  await adminCall('edit-stock-move', { id: move.id, was: moveView(move), ...moveView(changes) });
}

export async function deleteStockMove(move: StockMove) {
  await adminCall('delete-stock-move', { id: move.id, was: moveView(move) });
}

/** Confirma y registra en una sola transacción (en el servidor). El ID del pedido evita duplicados. */
export async function confirmOrderAndRecordSale(orderId: string, paymentFields: Partial<Order> = {}, requireConfirmed = false) {
  return adminCall<boolean>('confirm-order', { orderId, paymentFields, requireConfirmed });
}

/** Conserva la venta en el historial cuando se cancela el pedido. */
export async function cancelOrderAndSale(orderId: string) {
  await adminCall('cancel-order', { orderId });
}
