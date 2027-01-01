// Lectura del stock en el servidor, con las mismas reglas que el panel (src/lib/stock.ts).
import type { PoolClient } from 'pg';
import { perfumeMoves, stockCode, stockRows, stockSince, type StockMove, type StockSale } from '../stock';
import { saleFromRow, stockMoveFromRow } from '../supabaseMap';

type Queryable = Pick<PoolClient, 'query'>;

/** Movimientos de perfumes (sin botellas ni bolsas) y las ventas posteriores a su base. Con `codes`, solo los de esos códigos. */
export async function readStock(client: Queryable, codes?: string[]): Promise<{ moves: StockMove[]; sales: StockSale[] }> {
  const { rows } = await client.query(
    'select * from public.stock_moves where $1::text[] is null or code = any($1) order by created_at, id',
    [codes?.map(stockCode) ?? null],
  );
  const moves = perfumeMoves(rows.map(stockMoveFromRow));
  const since = stockSince(moves);
  const sales = since ? (await client.query('select id, date, status, items, created_at from public.sales where date >= $1', [since])).rows.map(saleFromRow) : [];
  return { moves, sales };
}

/** Mililitros que quedan de cada código cargado. Un código que no figura no tiene stock; null si todavía no se cargó ninguno. */
export async function stockByCode(client: Queryable): Promise<Record<string, number> | null> {
  const { moves, sales } = await readStock(client);
  if (!moves.length) return null;
  return Object.fromEntries(stockRows({ products: [], moves, sales, costPerMl: 0 }).map((row) => [row.code, row.ml ?? 0]));
}

const RECENT_MS = 5_000;
let recent: { at: number; levels: ReturnType<typeof stockByCode> } | undefined;

/** Lo mismo, releído como mucho cada 5 segundos: el checkout es público y comparte las conexiones con Caja. */
export function recentStock(client: Queryable) {
  if (recent && Date.now() - recent.at < RECENT_MS) return recent.levels;
  const levels = stockByCode(client);
  const read = { at: Date.now(), levels };
  recent = read;
  levels.catch(() => { if (recent === read) recent = undefined; });
  return levels;
}
