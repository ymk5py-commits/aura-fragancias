import type { Perfume } from '../types';
import type { CostRecipe } from './erp';
import { SALE_SIZES, paraguayDate, sizeMl, sortSizes, type Sale, type SaleSize } from './sales';

/**
 * Stock de perfume preparado, en mililitros por código, y de botellas y bolsas, en unidades.
 * No se guarda un saldo: se calcula con el último conteo, lo que entró y salió después, y las ventas de Caja.
 * Así editar o anular una venta corrige el stock solo.
 */
export const STOCK_KINDS = ['conteo', 'entrada', 'salida'] as const;
export type StockKind = typeof STOCK_KINDS[number];
export interface StockMove {
  id: string;
  code: string;
  /** conteo: lo que hay, reemplaza lo anterior. entrada: lo que se preparó o compró. salida: pérdidas, muestras, uso propio. */
  kind: StockKind;
  /** Mililitros; en botellas y bolsas, unidades. */
  ml: number;
  notes: string;
  createdAt?: string;
  /** Solo al enviar un conteo: hace cuántos milisegundos se anotó. Lo vendido desde ese momento se descuenta. */
  ageMs?: number;
}
/** Lo que se puede corregir de un movimiento ya guardado. */
export type StockMoveView = Pick<StockMove, 'kind' | 'ml' | 'notes'>;
export const MAX_STOCK_ML = 1_000_000;
export const MAX_COUNT_AGE_MS = 24 * 60 * 60 * 1000;
export const MAX_STOCK_MOVES = 500;

export interface StockRow {
  code: string;
  /** Vacío si el código no está en el catálogo. */
  name: string;
  /** Null: nunca se contó ni se cargó una entrada. */
  ml: number | null;
  /** Vendido desde el último conteo. */
  soldMl: number;
  countedAt: string | null;
  value: number | null;
}
export type StockSale = Pick<Sale, 'id' | 'date' | 'status' | 'items' | 'bags'> & { createdAt?: unknown };

export const stockCode = (code: string) => code.trim().toUpperCase();

/**
 * Botellas y bolsas: llevan los mismos movimientos que los perfumes, con la cantidad en unidades.
 * Las botellas tienen un código por presentación (BOTELLA-10) y cada frasco vendido lleva una. La bolsa va aparte: es una
 * sola para todos los tamaños, y cada venta dice cuántas lleva.
 */
export type SupplyKind = 'BOTELLA' | 'BOLSA';
export const BAG_CODE = 'BOLSA';
/**
 * También se usa dentro de una consulta (`code ~ $1`). Incluye los BOLSA-10 que se cargaron el 31 dic 2026, antes de
 * separar las bolsas: no se muestran ni cuentan, pero tampoco son un perfume.
 */
export const SUPPLY_CODE = /^(?:BOLSA|(?:BOTELLA|BOLSA)-[1-9][0-9]{0,3})$/;
export const isSupply = (code: string) => SUPPLY_CODE.test(stockCode(code));
const bottleCode = (size: SaleSize) => `BOTELLA-${sizeMl(size)}`;
/** Presentación de una botella; null si el código es de otra cosa. */
export function bottleSize(code: string): SaleSize | null {
  const clean = stockCode(code);
  return isSupply(clean) && clean.startsWith('BOTELLA-') ? `${clean.slice(8)} ML` : null;
}

/** Cómo se nombra un código en pantalla: «Botella de 10 ml», o el código del perfume. */
export function stockLabel(code: string) {
  if (!isSupply(code)) return code;
  const [kind, size] = stockCode(code).split('-');
  return size ? `${kind === 'BOTELLA' ? 'Botella de' : 'Bolsa para'} ${size} ml` : 'Bolsas';
}

/** La cantidad con su unidad: «48 unidades» o «310,7 ml». */
export function formatAmount(code: string, amount: number) {
  const number = amount.toLocaleString('es-PY');
  return isSupply(code) ? `${number} ${Math.abs(amount) === 1 ? 'unidad' : 'unidades'}` : `${number} ml`;
}

/** Mililitros con hasta dos decimales, sin los restos de sumar en coma flotante ni cero negativo. */
const roundMl = (ml: number) => Math.round(ml * 100) / 100 || 0;

/**
 * Mililitros escritos a mano: «1000», «1.000», «310.7» (como la balanza) o «310,7».
 * Tras un punto, tres cifras son miles y una o dos son decimales. Null si no se puede leer de una sola manera («1,000»).
 */
export function parseMl(text: string): number | null {
  const clean = text.trim();
  const match = /^(\d+)(?:[.,](\d{0,2}))?$/.exec(clean) ?? /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{0,2}))?$/.exec(clean);
  return match ? Number(`${match[1].replace(/\./g, '')}.${match[2] ?? ''}`) : null;
}

/** La cantidad escrita a mano para un código: mililitros, o unidades enteras en botellas y bolsas. */
export function parseAmount(code: string, text: string): number | null {
  const amount = parseMl(text);
  return amount !== null && isSupply(code) && !Number.isInteger(amount) ? null : amount;
}

/** Costo del líquido por ml según la receta de Costos. No incluye frasco, caja ni bolsa. */
export function liquidCostPerMl(recipe: Pick<CostRecipe, 'essencePercent' | 'fixativePercent' | 'essenceRate' | 'fixativeRate' | 'alcoholRate'>) {
  const alcoholPercent = 100 - recipe.essencePercent - recipe.fixativePercent;
  return (recipe.essencePercent * recipe.essenceRate + recipe.fixativePercent * recipe.fixativeRate + alcoholPercent * recipe.alcoholRate) / 100;
}

/** Texto ISO (navegador) o Date (servidor). Un Date pasado a texto pierde los milisegundos, que separan un conteo de su corrección. */
const time = (value: unknown) => (value instanceof Date ? value.getTime() : Date.parse(String(value ?? ''))) || 0;

interface Base { at: number; day: string; ml: number; countedAt: string | null }

/** Desde cuándo cuenta cada código: su último conteo o, si nunca se contó, su primera entrada (partiendo de cero). */
function stockBases(moves: StockMove[]) {
  const bases = new Map<string, Base>();
  for (const move of moves) {
    const code = stockCode(move.code);
    const at = time(move.createdAt);
    const current = bases.get(code);
    const isCount = move.kind === 'conteo';
    const replaces = !current || (isCount ? !current.countedAt || at > current.at : !current.countedAt && at < current.at);
    if (replaces) bases.set(code, { at, day: paraguayDate(at), ml: isCount ? move.ml : 0, countedAt: isCount ? move.createdAt ?? '' : null });
  }
  return bases;
}

/** Fecha desde la que hay que leer ventas: el día de la base vigente más vieja. Null si no hay stock cargado. */
export function stockSince(moves: StockMove[]): string | null {
  const days = [...stockBases(moves).values()].map((base) => base.day).sort();
  return days[0] ?? null;
}

/** Con cuántos días de ventas se mide el ritmo de cada código. */
export const PACE_DAYS = 30;

/** Primer día del ritmo: hoy también cuenta. */
function paceSince(today: string) {
  const day = new Date(`${today}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - (PACE_DAYS - 1));
  return day.toISOString().slice(0, 10);
}

/** Fecha desde la que el panel lee ventas: alcanza para descontar el stock y para medir el ritmo. Null si no hay stock cargado. */
export function salesSince(moves: StockMove[], today: string): string | null {
  const since = stockSince(moves);
  const pace = paceSince(today);
  return since && (since < pace ? since : pace);
}

/**
 * ¿La venta salió después de la base? Manda la fecha de la venta; en el mismo día, la hora en que se cargó.
 * Si coinciden hasta el milisegundo, descuenta: ante la duda no se vende de más.
 * Un pedido web lleva la fecha en que se confirmó, así que sigue la misma regla.
 */
function soldAfter(sale: StockSale, base: Base) {
  return sale.date > base.day || (sale.date === base.day && time(sale.createdAt) >= base.at);
}

type SaleUse = (sale: Pick<StockSale, 'status' | 'items' | 'bags'>) => Map<string, number>;
interface Level { left: number; sold: number; countedAt: string | null }

/** Lo que queda de cada código cargado: su base, más lo que entró, menos lo que salió y lo que llevaron las ventas. */
function levels(moves: StockMove[], sales: StockSale[], use: SaleUse): Map<string, Level> {
  const bases = stockBases(moves);
  const moved = new Map<string, number>();
  const sold = new Map<string, number>();
  const add = (map: Map<string, number>, code: string, amount: number) => map.set(code, (map.get(code) ?? 0) + amount);
  for (const move of moves) {
    const code = stockCode(move.code);
    const base = bases.get(code)!;
    if (move.kind === 'conteo' || (base.countedAt !== null && time(move.createdAt) <= base.at)) continue;
    add(moved, code, move.kind === 'entrada' ? move.ml : -move.ml);
  }
  for (const sale of sales) {
    for (const [code, amount] of use(sale)) {
      const base = bases.get(code);
      if (base && soldAfter(sale, base)) add(sold, code, amount);
    }
  }
  return new Map([...bases].map(([code, base]) => {
    const out = sold.get(code) ?? 0;
    return [code, { left: roundMl(base.ml + (moved.get(code) ?? 0) - out), sold: out, countedAt: base.countedAt }];
  }));
}

/** Los movimientos de perfumes: lo único que define si se puede vender. */
export const perfumeMoves = (moves: StockMove[]) => moves.filter((move) => !isSupply(move.code));

export function stockRows({ products, moves, sales, costPerMl }: {
  products: Pick<Perfume, 'code' | 'name'>[]; moves: StockMove[]; sales: StockSale[]; costPerMl: number;
}): StockRow[] {
  const loaded = levels(perfumeMoves(moves), sales, saleMl);
  const names = new Map(products.map((product) => [stockCode(product.code), product.name]));
  return [...new Set([...names.keys(), ...loaded.keys()])].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map((code) => {
    const level = loaded.get(code);
    const ml = level?.left ?? null;
    return { code, name: names.get(code) ?? '', ml, soldMl: level?.sold ?? 0, countedAt: level?.countedAt ?? null, value: ml === null ? null : Math.round(Math.max(0, ml) * costPerMl) };
  });
}

/** Lo que queda de un código con estos movimientos y ventas. Sirve para mostrar un cambio antes de guardarlo. */
export function levelOf(code: string, moves: StockMove[], sales: StockSale[]): number | null {
  const own = moves.filter((move) => stockCode(move.code) === code);
  return levels(own, sales, isSupply(code) ? saleSupplies : saleMl).get(code)?.left ?? null;
}

export interface SupplyRow {
  code: string; kind: SupplyKind;
  /** Null en la bolsa: es la misma para todos los tamaños. */
  size: SaleSize | null;
  /** Null: nunca se contó ni se cargó una entrada. */
  units: number | null;
  /** Vendidas desde el último conteo. */
  sold: number;
  countedAt: string | null;
  /** Al costo de Costos. Null: sin contar o sin costo cargado. */
  value: number | null;
}

/** Una botella por presentación de Costos (y las que se quitaron, si tienen algo cargado) y, al final, la bolsa. */
export function supplyRows({ packaging, bagCost, moves, sales }: Pick<CostRecipe, 'packaging' | 'bagCost'> & { moves: StockMove[]; sales: StockSale[] }): SupplyRow[] {
  const loaded = levels(moves.filter((move) => isSupply(move.code)), sales, saleSupplies);
  const row = (kind: SupplyKind, code: string, size: SaleSize | null, cost = 0): SupplyRow => {
    const level = loaded.get(code);
    return { code, kind, size, units: level?.left ?? null, sold: level?.sold ?? 0, countedAt: level?.countedAt ?? null, value: level && cost ? Math.max(0, level.left) * cost : null };
  };
  const sizes = sortSizes([...Object.keys(packaging), ...[...loaded.keys()].flatMap((code) => bottleSize(code) ?? [])]).filter((size) => sizeMl(size) > 0);
  return [...sizes.map((size) => row('BOTELLA', bottleCode(size), size, packaging[size]?.bottle)), row('BOLSA', BAG_CODE, null, bagCost)];
}

/** Con menos unidades que estas se avisa en rojo (pedido de Croman, 31 dic 2026). */
export const LOW_UNITS = 5;
export type LowSupply = SupplyRow & { units: number };
const isLowSupply = (row: SupplyRow): row is LowSupply => row.units !== null && row.units < LOW_UNITS;

/** Botellas y bolsas para reponer, de la que menos queda a la que más. Las que nunca se contaron no avisan. */
export const lowSupplies = (rows: SupplyRow[]): LowSupply[] => rows.filter(isLowSupply).sort((a, b) => a.units - b.units);

/** Cuántas quedan, para mostrarlo tal cual después del nombre. */
export function supplyReason({ units }: Pick<LowSupply, 'units'>) {
  if (units < 0) return 'en negativo, hay que contarlas';
  if (units === 0) return 'no quedan';
  return units === 1 ? 'queda 1' : `quedan ${units}`;
}

/** Un código en negativo es un conteo por corregir: no achica el total. */
export function stockTotals(rows: StockRow[]) {
  return {
    ml: roundMl(rows.reduce((sum, row) => sum + Math.max(0, row.ml ?? 0), 0)),
    value: rows.reduce((sum, row) => sum + (row.value ?? 0), 0),
    withStock: rows.filter((row) => (row.ml ?? 0) > 0).length,
    missing: rows.filter((row) => row.ml === null).length,
    negative: rows.filter((row) => (row.ml ?? 0) < 0).length,
  };
}

/** Menos que esto ya no da un frasco de 50 ml. */
export const LOW_ML = 50;
/** Lo que macera un lote nuevo antes de poder venderse. */
export const RESTOCK_DAYS = 21;

export interface LowStock {
  code: string; name: string; ml: number;
  /** Vendido en los últimos 30 días. */
  recentMl: number;
  /** Días que alcanza a ese ritmo. Null: no se vendió en esos días. */
  daysLeft: number | null;
}

/**
 * Perfumes para reponer, del más urgente al menos: quedan menos de 50 ml, o menos de lo que se vende mientras
 * macera un lote nuevo. Solo los que están a la venta y ya se contaron.
 */
export function lowStock({ rows, products, sales, today }: {
  rows: StockRow[]; products: Pick<Perfume, 'code' | 'visible'>[]; sales: StockSale[]; today: string;
}): LowStock[] {
  const onSale = new Set(products.filter((product) => product.visible !== false).map((product) => stockCode(product.code)));
  const since = paceSince(today);
  const recent = new Map<string, number>();
  for (const sale of sales) {
    if (sale.date < since || sale.date > today) continue;
    for (const [code, ml] of saleMl(sale)) recent.set(code, (recent.get(code) ?? 0) + ml);
  }
  const low: LowStock[] = [];
  for (const { code, name, ml } of rows) {
    if (ml === null || !onSale.has(code)) continue;
    const recentMl = recent.get(code) ?? 0;
    if (ml >= LOW_ML && ml * PACE_DAYS >= recentMl * RESTOCK_DAYS) continue;
    low.push({ code, name, ml, recentMl, daysLeft: recentMl ? Math.floor((Math.max(0, ml) * PACE_DAYS) / recentMl) : null });
  }
  const urgency = ({ ml, daysLeft }: LowStock) => (ml <= 0 ? -1 : daysLeft ?? Infinity);
  return low.sort((a, b) => (urgency(a) === urgency(b) ? a.ml - b.ml : urgency(a) - urgency(b)));
}

/** Por qué hay que reponerlo, para mostrarlo tal cual. */
export function lowReason({ ml, daysLeft }: LowStock) {
  if (ml < 0) return 'En negativo, hay que contarlo';
  if (ml === 0) return 'Se terminó';
  if (daysLeft === null || daysLeft >= RESTOCK_DAYS) return `No llega a un frasco de ${LOW_ML} ml`;
  if (daysLeft === 0) return 'No alcanza para un día';
  return daysLeft === 1 ? 'Alcanza para 1 día' : `Alcanza para unos ${daysLeft} días`;
}

/** Mililitros que lleva una venta de cada código. Los testers no llevan; una venta anulada, tampoco. */
function saleMl(sale: Pick<StockSale, 'status' | 'items'> | null) {
  const need = new Map<string, number>();
  if (!sale || sale.status === 'anulada') return need;
  for (const item of sale.items) {
    const code = stockCode(item.code);
    const ml = item.quantity * sizeMl(item.size);
    if (code && ml) need.set(code, (need.get(code) ?? 0) + ml);
  }
  return need;
}

/** Lo que lleva una venta: una botella por frasco (los testers, no) y las bolsas que se indicaron. Una venta anulada no lleva nada. */
function saleSupplies(sale: Pick<StockSale, 'status' | 'items' | 'bags'>) {
  const need = new Map<string, number>();
  if (sale.status === 'anulada') return need;
  for (const item of sale.items) {
    if (!sizeMl(item.size)) continue;
    const code = bottleCode(item.size);
    need.set(code, (need.get(code) ?? 0) + item.quantity);
  }
  if (sale.bags) need.set(BAG_CODE, sale.bags);
  return need;
}

export interface SaleStockLine {
  code: string;
  /** Mililitros que lleva la venta de este código. */
  needed: number;
  /** Lo que hay sin contar esta venta. Null: nunca se cargó. */
  available: number | null;
  /** Lo que queda con esta venta. */
  after: number | null;
  /** Falso si la venta es anterior al conteo: el conteo ya la incluye y no descuenta. */
  deducts: boolean;
  /** No alcanza: la venta no se puede guardar. */
  short: boolean;
}

/**
 * Qué le hace una venta al stock de cada código. La usan el formulario (para avisar) y el servidor (para impedirlo).
 * No alcanza cuando el código quedaría en negativo por esta venta: cambiar el cliente o el cobro de una venta ya
 * guardada, o bajarle la cantidad, se permite aunque el código esté en negativo.
 * Un código sin conteo ni entradas no tiene stock.
 */
export function saleStock({ sale, previous, moves, sales }: {
  sale: StockSale;
  /** La misma venta como está guardada, o null si es nueva. */
  previous: StockSale | null;
  moves: StockMove[]; sales: StockSale[];
}): SaleStockLine[] {
  const need = saleMl(sale);
  if (!need.size) return [];
  const others = sales.filter((other) => other.id !== sale.id);
  const own = perfumeMoves(moves);
  const left = (list: StockSale[]) => levels(own, list, saleMl);
  // La hora de carga la pone la base: la de una venta nueva es ahora, posterior a cualquier conteo.
  // Reactivar una anulada es sacarla otra vez del stock, así que también cuenta desde ahora.
  const keepsTime = previous && previous.status !== 'anulada';
  const next: StockSale = { ...sale, createdAt: keepsTime ? previous.createdAt : new Date(8.64e15) };
  const without = left(others);
  const before = previous ? left([...others, previous]) : without;
  const after = left([...others, next]);
  const had = saleMl(previous);
  return [...need].map(([code, needed]) => {
    const available = without.get(code)?.left ?? null;
    if (available === null) return { code, needed, available, after: null, deducts: true, short: needed > (had.get(code) ?? 0) };
    const then = after.get(code)!.left;
    return { code, needed, available, after: then, deducts: then !== available, short: then < 0 && then < before.get(code)!.left };
  });
}

/** Por qué no alcanza un código, para mostrarlo tal cual. */
export function shortReason({ code, available, needed }: Pick<SaleStockLine, 'code' | 'available' | 'needed'>) {
  if (available === null) return `${code} no tiene stock cargado: revisá el código; si está bien, una administradora tiene que cargar su conteo en Stock.`;
  if (available <= 0) return `${code} no tiene stock.`;
  return `${code} no alcanza: quedan ${formatAmount(code, available)} y la venta lleva ${formatAmount(code, needed)}.`;
}

export function stockIssue(short: Pick<SaleStockLine, 'code' | 'available' | 'needed'>[]): string | null {
  return short.length ? `No se puede vender sin stock. ${short.map(shortReason).join(' ')}` : null;
}

/** Frascos enteros de una presentación que salen de lo que queda de un código. */
export function bottles(ml: number | null, size: SaleSize) {
  const each = sizeMl(size);
  return each ? Math.floor(Math.max(0, ml ?? 0) / each) : 0;
}

export interface SaleValue { size: SaleSize; price: number; units: number; value: number; /** Lo que sobra sin completar un frasco. */ leftMl: number }

/** Cuánto se cobraría si todo el stock se envasara en una sola presentación, a su precio actual. Son alternativas: no se suman. */
export function saleValues(rows: Pick<StockRow, 'ml'>[], prices: Record<SaleSize, number>): SaleValue[] {
  return sortSizes(Object.keys(prices)).filter((size) => sizeMl(size) > 0 && prices[size] > 0).map((size) => {
    const units = rows.reduce((sum, row) => sum + bottles(row.ml, size), 0);
    const total = rows.reduce((sum, row) => sum + Math.max(0, row.ml ?? 0), 0);
    return { size, price: prices[size], units, value: units * prices[size], leftMl: roundMl(total - units * sizeMl(size)) };
  });
}

/** Presentaciones de la tienda que no entran en lo que queda de un código. */
export function soldOutSizes(ml: number | null): SaleSize[] {
  return SALE_SIZES.filter((size) => !bottles(ml, size));
}

export interface CartLine { code: string; size: SaleSize; quantity: number }

/** Lo que manda el carrito para controlar el stock. Null si no tiene la forma esperada. */
export function parseCartLines(input: unknown): CartLine[] | null {
  const items = (input as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || !items.length || items.length > 50) return null;
  const lines: CartLine[] = [];
  for (const item of items as Partial<CartLine>[]) {
    const { code, size, quantity } = item ?? {};
    if (typeof code !== 'string' || !code.trim() || code.length > 60) return null;
    if (!(SALE_SIZES as readonly unknown[]).includes(size)) return null;
    if (!Number.isSafeInteger(quantity) || quantity! < 1 || quantity! > 1000) return null;
    lines.push({ code, size: size!, quantity: quantity! });
  }
  return lines;
}

/**
 * Códigos del carrito que no alcanzan. `soldOut`: no entra ni la presentación más chica. Es público: no devuelve los
 * mililitros, aunque quien pregunte muchas cantidades puede estimarlos.
 */
export function cartShort(lines: CartLine[], levels: Record<string, number> | null): { code: string; soldOut: boolean }[] {
  if (!levels) return [];
  return [...saleMl({ status: 'pagada', items: lines.map((line) => ({ ...line, name: '', unitPrice: 0, unitCost: null })) })]
    .filter(([code, needed]) => needed > (levels[code] ?? 0))
    .map(([code]) => ({ code, soldOut: soldOutSizes(levels[code] ?? null).length === SALE_SIZES.length }));
}

export function validateStockMove(move: StockMove): string | null {
  if (!move || typeof move !== 'object') return 'Movimiento de stock inválido.';
  if (typeof move.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(move.id)) return 'El movimiento necesita un identificador válido.';
  if (typeof move.code !== 'string' || !move.code.trim() || move.code.length > 60) return 'Elegí un código.';
  if (!STOCK_KINDS.includes(move.kind)) return 'Elegí si es conteo, entrada o salida.';
  const supply = isSupply(move.code);
  if (supply && !(Number.isSafeInteger(move.ml) && move.ml >= 0)) return 'Las botellas y bolsas van en unidades enteras, sin negativos.';
  if (roundMl(move.ml) !== move.ml || move.ml < 0) return 'Los mililitros no pueden ser negativos y llevan hasta dos decimales.';
  if (move.ml > MAX_STOCK_ML) return `El máximo por código es ${formatAmount(move.code, MAX_STOCK_ML)}.`;
  if (move.kind !== 'conteo' && move.ml === 0) return `Cargá ${supply ? 'cuántas unidades' : 'cuántos mililitros'} entraron o salieron.`;
  if (move.ageMs !== undefined && (!Number.isSafeInteger(move.ageMs) || move.ageMs < 0 || move.ageMs > MAX_COUNT_AGE_MS)) return 'El conteo se anotó hace más de un día. Volvé a contarlo.';
  if (typeof move.notes !== 'string' || move.notes.length > 300) return 'La nota es demasiado larga.';
  return null;
}
