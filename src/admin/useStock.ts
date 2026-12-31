import { useEffect, useState } from 'react';
import type { StockMove, StockSale } from '../lib/stock';

export type StockData = { moves: StockMove[]; sales: StockSale[] };
export type SubscribeStock = (callback: (stock: StockData) => void, onError: (error: Error) => void) => Promise<() => void>;

/** Movimientos y ventas con los que se calcula el stock, al día mientras se usa. Cambiar `reload` lo vuelve a leer. */
export function useStock(subscribe?: SubscribeStock, reload = 0) {
  const [data, setData] = useState<StockData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!subscribe) { setData(null); setError(''); return; } // al volver a abrir no muestra datos viejos
    let cancelled = false; let unsubscribe: (() => void) | undefined;
    const fail = (e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); };
    void subscribe((next) => { if (!cancelled) { setData(next); setError(''); } }, fail)
      .then((stop) => { if (cancelled) stop(); else unsubscribe = stop; }).catch(fail);
    return () => { cancelled = true; unsubscribe?.(); };
  }, [subscribe, reload]);
  return { data, error };
}
