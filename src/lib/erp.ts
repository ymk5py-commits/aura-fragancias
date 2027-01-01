import { FIXED_SIZES, MAX_SALE_SIZES, PAYMENT_METHODS, TESTER_SIZE, csvCell, isSaleSize, saleTotals, sizeMl, sortSizes, type Sale, type SaleSize } from './sales';

export const EXPENSE_TYPES = ['Operativo', 'Mercadería', 'Inversión', 'Retiro'] as const;
export type ExpenseType = typeof EXPENSE_TYPES[number];
export interface Expense {
  id: string;
  date: string;
  type: ExpenseType;
  category: string;
  description: string;
  payee: string;
  amount: number;
  paymentMethod: string;
  status: 'pagado' | 'pendiente' | 'anulado';
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PackagingCosts { bottle: number; box: number; label: number; largeLabel: number; other: number }
/** Lo que lleva cada frasco. La bolsa no: va aparte (`bagCost`); una guardada acá de antes se ignora. */
export const PACKAGING_KEYS = ['bottle', 'box', 'label', 'largeLabel', 'other'] as const;
export interface CostRecipe {
  essencePercent: number;
  fixativePercent: number;
  essenceRate: number;
  fixativeRate: number;
  alcoholRate: number;
  /** Una entrada por presentación: las de la tienda (10, 30 y 50 ML) y las que se crean en Costos. */
  packaging: Record<SaleSize, PackagingCosts>;
  /** Costo de una bolsa, la misma para todos los tamaños. Se cobra por bolsa en cada venta, no por frasco. */
  bagCost: number;
  /** Precio de venta sugerido para Caja de las presentaciones creadas en Costos (las de la tienda usan el precio de Configuración). */
  prices?: Record<SaleSize, number>;
}
export const INITIAL_RECIPE: CostRecipe = {
  essencePercent: 30, fixativePercent: 5, essenceRate: 550, fixativeRate: 120, alcoholRate: 24,
  packaging: {
    [TESTER_SIZE]: { bottle: 0, box: 0, label: 0, largeLabel: 0, other: 2500 },
    '10 ML': { bottle: 5500, box: 0, label: 0, largeLabel: 0, other: 200 },
    '30 ML': { bottle: 6400, box: 1900, label: 400, largeLabel: 0, other: 600 },
    '50 ML': { bottle: 8500, box: 1900, label: 400, largeLabel: 857, other: 0 },
  },
  bagCost: 1300, // 200 bolsas: Gs. 240.000 más Gs. 20.000 de delivery (30 dic 2026)
  prices: { [TESTER_SIZE]: 6000 },
};

/** Las recetas guardadas antes del tester o de separar la bolsa no los traen: se completan con sus valores iniciales. */
export function withFixedSizes(saved: Omit<CostRecipe, 'bagCost'> & { bagCost?: number }): CostRecipe {
  const recipe = saved.bagCost === undefined ? { ...saved, bagCost: INITIAL_RECIPE.bagCost } : saved as CostRecipe;
  if (recipe.packaging?.[TESTER_SIZE]) return recipe;
  return {
    ...recipe,
    packaging: { [TESTER_SIZE]: INITIAL_RECIPE.packaging[TESTER_SIZE], ...recipe.packaging },
    prices: { [TESTER_SIZE]: INITIAL_RECIPE.prices![TESTER_SIZE], ...recipe.prices },
  };
}

export const emptyPackaging = (): PackagingCosts => ({ bottle: 0, box: 0, label: 0, largeLabel: 0, other: 0 });
export const recipeSizes = (recipe: Pick<CostRecipe, 'packaging'>): SaleSize[] => sortSizes(Object.keys(recipe.packaging));
/** Presentación sin packaging cargado: su costo solo incluye el líquido, hasta que se completen frasco, caja, etc. */
export const packagingMissing = (recipe: Pick<CostRecipe, 'packaging'>, size: SaleSize) =>
  !recipe.packaging[size] || PACKAGING_KEYS.every((key) => !recipe.packaging[size][key]);

export function recipeCost(recipe: CostRecipe, size: SaleSize) {
  if (!recipe.packaging[size]) throw new Error(`No hay costos cargados para ${size}.`);
  const ml = sizeMl(size);
  const essence = ml * recipe.essencePercent / 100;
  const fixative = ml * recipe.fixativePercent / 100;
  const alcohol = ml - essence - fixative;
  const liquid = essence * recipe.essenceRate + fixative * recipe.fixativeRate + alcohol * recipe.alcoholRate;
  const packaging = PACKAGING_KEYS.reduce((sum, key) => sum + recipe.packaging[size][key], 0);
  return { essence, fixative, alcohol, liquid: Math.round(liquid), packaging, total: Math.round(liquid + packaging) };
}

export function validateRecipe(recipe: CostRecipe) {
  if (!recipe || typeof recipe !== 'object' || !recipe.packaging || typeof recipe.packaging !== 'object') return 'Revisá los costos y porcentajes.';
  const sizes = Object.keys(recipe.packaging);
  if (!sizes.every(isSaleSize)) return 'Una presentación tiene un nombre inválido. Usá solo mililitros enteros, por ejemplo 100 ML.';
  if (!FIXED_SIZES.every((size) => sizes.includes(size))) return 'El tester y las presentaciones de la tienda (10, 30 y 50 ML) no se pueden quitar.';
  if (sizes.length > MAX_SALE_SIZES) return `Podés tener hasta ${MAX_SALE_SIZES} presentaciones.`;
  const packs = Object.values(recipe.packaging);
  if (!packs.every((pack) => pack && typeof pack === 'object' && PACKAGING_KEYS.every((key) => key in pack))) return 'Revisá los costos y porcentajes.';
  const values = [recipe.essencePercent, recipe.fixativePercent, recipe.essenceRate, recipe.fixativeRate, recipe.alcoholRate, ...packs.flatMap((pack) => PACKAGING_KEYS.map((key) => pack[key]))];
  if (!values.every((n) => Number.isFinite(n) && n >= 0 && n <= 1e9)) return 'Revisá los costos y porcentajes.';
  if (!Number.isSafeInteger(recipe.bagCost) || recipe.bagCost < 0 || recipe.bagCost > 1e9) return 'Revisá el costo por bolsa. Si no ves ese campo, actualizá el panel.';
  if (recipe.essencePercent + recipe.fixativePercent > 100) return 'Los porcentajes de esencia y fijador no pueden superar el 100%.';
  if (recipe.prices !== undefined) {
    const entries = recipe.prices && typeof recipe.prices === 'object' ? Object.entries(recipe.prices) : null;
    if (!entries || !entries.every(([size, price]) => sizes.includes(size) && Number.isSafeInteger(price) && price >= 0 && price <= 1e9)) return 'Revisá los precios de venta sugeridos.';
  }
  return null;
}

export function validateExpense(expense: Expense) {
  const date = new Date(`${expense.date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expense.date) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== expense.date) return 'Elegí una fecha válida.';
  if (!EXPENSE_TYPES.includes(expense.type) || !['pagado', 'pendiente', 'anulado'].includes(expense.status)) return 'Revisá el tipo y el estado.';
  if (!expense.id || expense.id.includes('/')) return 'El gasto necesita un identificador válido.';
  if (!PAYMENT_METHODS.includes(expense.paymentMethod)) return 'Elegí una forma de pago.';
  if (!expense.category.trim() || !expense.description.trim()) return 'Completá la categoría y el detalle.';
  if (expense.category.length > 100 || expense.description.length > 300 || expense.payee.length > 120 || expense.notes.length > 2000) return 'Uno de los textos es demasiado largo.';
  if (!Number.isSafeInteger(expense.amount) || expense.amount <= 0 || expense.amount > 1e12) return 'El monto debe ser un entero mayor que cero.';
  return null;
}

/**
 * Lo que entró a la caja en un período: lo cobrado de las ventas del período menos lo que se pagó otro día
 * (la seña queda en el mes de la venta) más los pagos recibidos en el período (`payments`: ventas con paidAt en él).
 * Una venta vendida y pagada en el mismo período está en las dos listas y cuenta una sola vez.
 */
function cashIn(sales: Pick<Sale, 'status' | 'collected' | 'paidAmount'>[], payments: Pick<Sale, 'status' | 'paidAmount'>[]) {
  return sales.filter((s) => s.status !== 'anulada').reduce((sum, s) => sum + s.collected - (s.paidAmount ?? 0), 0)
    + payments.filter((s) => s.status !== 'anulada').reduce((sum, s) => sum + (s.paidAmount ?? 0), 0);
}

export function erpSummary(sales: Sale[], expenses: Expense[], payments: Pick<Sale, 'status' | 'paidAmount'>[] = []) {
  const active = sales.filter((s) => s.status !== 'anulada');
  const totals = active.map(saleTotals);
  const exp = expenses.filter((e) => e.status !== 'anulado');
  const paid = expenses.filter((e) => e.status === 'pagado');
  const sum = (type: ExpenseType) => exp.filter((e) => e.type === type).reduce((s, e) => s + e.amount, 0);
  const costsComplete = totals.every((t) => t.costsComplete);
  const grossProfit = costsComplete ? totals.reduce((s, t) => s + (t.profit || 0), 0) : null;
  const operating = sum('Operativo');
  const collected = cashIn(sales, payments);
  const saleCashCosts = active.reduce((s, sale) => s + sale.deliveryActual + sale.otherCosts, 0);
  return {
    count: active.length, units: totals.reduce((s, t) => s + t.units, 0),
    revenue: totals.reduce((s, t) => s + t.revenue, 0), collected,
    receivable: totals.reduce((s, t) => s + t.balance, 0),
    productCost: totals.reduce((s, t) => s + t.productCost, 0),
    deliveryMargin: totals.reduce((s, t) => s + t.deliveryDifference, 0),
    otherCosts: active.reduce((s, sale) => s + sale.otherCosts, 0),
    grossProfit, operating, netProfit: grossProfit == null ? null : grossProfit - operating,
    merchandise: sum('Mercadería'), investment: sum('Inversión'), withdrawals: sum('Retiro'),
    cashFlow: collected - saleCashCosts - paid.reduce((s, e) => s + e.amount, 0),
    payable: exp.filter((e) => e.status === 'pendiente').reduce((s, e) => s + e.amount, 0),
    missingCosts: totals.filter((t) => !t.costsComplete).length,
  };
}

/** Saldo de la cuenta al empezar un mes. Desde ese mes, la caja arrastra el saldo de un mes al siguiente. */
export interface CashOpening { month: string; amount: number }

export function validateCashOpening(opening: CashOpening) {
  if (!opening || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(opening.month))) return 'Elegí el mes del saldo inicial.';
  if (!Number.isSafeInteger(opening.amount) || Math.abs(opening.amount) > 1e12) return 'El saldo debe ser un número entero.';
  return null;
}

/** Flujo de caja de movimientos sueltos: cobros − delivery real − comisiones − gastos pagados. Igual que erpSummary().cashFlow. */
export function cashFlowOf(
  sales: Pick<Sale, 'status' | 'collected' | 'deliveryActual' | 'otherCosts' | 'paidAmount'>[],
  expenses: Pick<Expense, 'status' | 'amount'>[],
  payments: Pick<Sale, 'status' | 'paidAmount'>[] = [],
) {
  const active = sales.filter((s) => s.status !== 'anulada');
  return cashIn(sales, payments) - active.reduce((sum, s) => sum + s.deliveryActual + s.otherCosts, 0)
    - expenses.filter((e) => e.status === 'pagado').reduce((sum, e) => sum + e.amount, 0);
}

/**
 * Saldo inicial y final de caja del mes elegido.
 * Inicial = saldo cargado + flujo de todos los meses entre el saldo cargado y el mes anterior.
 * Null si no hay saldo cargado o el mes es anterior a él.
 */
export function cashBalance(opening: CashOpening | null, month: string, previousFlow: number | null, monthFlow: number) {
  if (!opening || month < opening.month || previousFlow == null) return null;
  const start = opening.amount + (month === opening.month ? 0 : previousFlow);
  return { start, end: start + monthFlow };
}

export function expensesCsv(expenses: Expense[]) {
  return '\uFEFF' + [
    ['Movimiento', 'Fecha', 'Tipo', 'Categoría', 'Detalle', 'Proveedor / socio', 'Monto', 'Pago', 'Estado', 'Notas'],
    ...expenses.map((e) => [e.id, e.date, e.type, e.category, e.description, e.payee, e.amount, e.paymentMethod, e.status, e.notes]),
  ].map((row) => row.map(csvCell).join(';')).join('\r\n');
}
