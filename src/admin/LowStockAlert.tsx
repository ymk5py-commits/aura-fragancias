import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { LOW_ML, RESTOCK_DAYS, PACE_DAYS, lowReason, type LowStock } from '../lib/stock';

const SHOWN = 6;
const lowTitle = (count: number) => count === 1 ? '1 perfume para reponer' : `${count} perfumes para reponer`;
const actionClass = 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-red-700 px-4 text-xs font-semibold text-white hover:bg-red-800';

/** Aviso rojo de lo que hay que reponer. En Resumen lleva la lista; en Stock la lista es la tabla, y alcanza con el aviso. */
export default function LowStockAlert({ low, action, onAction, list = false }: { low: LowStock[]; action: string; onAction: () => void; list?: boolean }) {
  if (!low.length) return null;
  return <section aria-labelledby="para-reponer" className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-900 sm:p-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex gap-3">
        <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-red-700" />
        <div><h3 id="para-reponer" className="text-base font-semibold">{lowTitle(low.length)}</h3><p className="mt-1 max-w-2xl text-xs leading-relaxed text-red-800">Quedan menos de {LOW_ML} ml, o se terminan antes de los {RESTOCK_DAYS} días que macera un lote nuevo si se sigue vendiendo como en los últimos {PACE_DAYS} días.</p></div>
      </div>
      <button type="button" className={actionClass} onClick={onAction}>{action}</button>
    </div>
    {list && <ul className="mt-4 grid grid-cols-1 border-t border-red-200 sm:grid-cols-2 sm:gap-x-8">{low.slice(0, SHOWN).map((item) => <li key={item.code} className="flex items-baseline justify-between gap-3 border-b border-red-200 py-2.5">
      <span className="min-w-0"><span className="block truncate text-sm font-semibold">{item.name}</span><span className="block text-xs text-red-800">{item.code} · {lowReason(item)}</span></span>
      <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">{item.ml.toLocaleString('es-PY')} ml</span>
    </li>)}</ul>}
    {list && low.length > SHOWN && <p className="mt-3 text-xs text-red-800">Y {low.length - SHOWN} más en Stock.</p>}
  </section>;
}
