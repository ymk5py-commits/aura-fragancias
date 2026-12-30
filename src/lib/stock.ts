import type { Perfume } from '../types';
import type { CostRecipe } from './erp';
import { paraguayDate, sizeMl, type Sale } from './sales';

/**
 * Stock de perfume preparado, en mililitros por código.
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
  ml: number;
  notes: string;
  createdAt?: string;
  /** Solo al enviar un conteo: hace cuántos milisegundos se anotó. Lo vendido desde ese momento se descuenta. */
  ageMs?: number;
}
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
export type StockSale = Pick<Sale, 'date' | 'status' | 'items'> & { createdAt?: unknown };

export const stockCode = (code: string) => code.trim().toUpperCase();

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

/** Costo del líquido por ml según la receta de Costos. No incluye frasco, caja ni bolsa. */
export function liquidCostPerMl(recipe: Pick<CostRecipe, 'essencePercent' | 'fixativePercent' | 'essenceRate' | 'fixativeRate' | 'alcoholRate'>) {
  const alcoholPercent = 100 - recipe.essencePercent - recipe.fixativePercent;
  return (recipe.essencePercent * recipe.essenceRate + recipe.fixativePercent * recipe.fixativeRate + alcoholPercent * recipe.alcoholRate) / 100;
}

const time = (value: unknown) => Date.parse(String(value ?? '')) || 0;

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

/**
 * ¿La venta salió después de la base? Manda la fecha de la venta; en el mismo día, la hora en que se cargó.
 * Un pedido web lleva la fecha en que se confirmó, así que sigue la misma regla.
 */
function soldAfter(sale: StockSale, base: Base) {
  return sale.date > base.day || (sale.date === base.day && time(sale.createdAt) > base.at);
}

export function stockRows({ products, moves, sales, costPerMl }: {
  products: Pick<Perfume, 'code' | 'name'>[]; moves: StockMove[]; sales: StockSale[]; costPerMl: number;
}): StockRow[] {
  const bases = stockBases(moves);
  const moved = new Map<string, number>();
  const sold = new Map<string, number>();
  const add = (map: Map<string, number>, code: string, ml: number) => map.set(code, (map.get(code) ?? 0) + ml);
  for (const move of moves) {
    const code = stockCode(move.code);
    const base = bases.get(code)!;
    if (move.kind === 'conteo' || (base.countedAt !== null && time(move.createdAt) <= base.at)) continue;
    add(moved, code, move.kind === 'entrada' ? move.ml : -move.ml);
  }
  for (const sale of sales) {
    if (sale.status === 'anulada') continue;
    for (const item of sale.items) {
      const code = stockCode(item.code);
      const base = bases.get(code);
      if (base && soldAfter(sale, base)) add(sold, code, item.quantity * sizeMl(item.size));
    }
  }
  const names = new Map(products.map((product) => [stockCode(product.code), product.name]));
  return [...new Set([...names.keys(), ...bases.keys()])].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map((code) => {
    const base = bases.get(code);
    const soldMl = sold.get(code) ?? 0;
    const ml = base ? roundMl(base.ml + (moved.get(code) ?? 0) - soldMl) : null;
    return { code, name: names.get(code) ?? '', ml, soldMl, countedAt: base?.countedAt ?? null, value: ml === null ? null : Math.round(Math.max(0, ml) * costPerMl) };
  });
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

export function validateStockMove(move: StockMove): string | null {
  if (!move || typeof move !== 'object') return 'Movimiento de stock inválido.';
  if (typeof move.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(move.id)) return 'El movimiento necesita un identificador válido.';
  if (typeof move.code !== 'string' || !move.code.trim() || move.code.length > 60) return 'Elegí un código.';
  if (!STOCK_KINDS.includes(move.kind)) return 'Elegí si es conteo, entrada o salida.';
  if (roundMl(move.ml) !== move.ml || move.ml < 0) return 'Los mililitros no pueden ser negativos y llevan hasta dos decimales.';
  if (move.ml > MAX_STOCK_ML) return `El máximo por código es ${MAX_STOCK_ML.toLocaleString('es-PY')} mililitros.`;
  if (move.kind !== 'conteo' && move.ml === 0) return 'Cargá cuántos mililitros entraron o salieron.';
  if (move.ageMs !== undefined && (!Number.isSafeInteger(move.ageMs) || move.ageMs < 0 || move.ageMs > MAX_COUNT_AGE_MS)) return 'El conteo se anotó hace más de un día. Volvé a contarlo.';
  if (typeof move.notes !== 'string' || move.notes.length > 300) return 'La nota es demasiado larga.';
  return null;
}
