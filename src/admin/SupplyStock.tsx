import React, { useState } from 'react';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { LOW_UNITS, parseAmount, stockLabel, validateStockMove, type StockMove, type SupplyRow } from '../lib/stock';
import { inputClass, money, primaryClass, secondaryClass } from './ErpForms';
import { Reading, badAmount, nextCountField } from './StockMoveForm';

const KIND = { BOTELLA: 'Botellas', BOLSA: 'Bolsas' } as const;

function Units({ row, readOnly }: { row: SupplyRow; readOnly: boolean }) {
  if (row.units === null) return <p className="mt-0.5 text-sm text-zinc-500">Sin cargar</p>;
  const low = row.units < LOW_UNITS;
  return <>
    <p className={`mt-0.5 text-lg font-semibold leading-tight tabular-nums ${low ? 'text-red-700' : 'text-zinc-900'}`}>{row.units.toLocaleString('es-PY')}</p>
    {low && <p className="mt-0.5 text-[11px] font-semibold text-red-700">{row.units < 0 ? 'En negativo: hay que contarlas' : 'Hay que reponer'}</p>}
    <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500 tabular-nums">{row.sold > 0 ? `Vendidas: ${row.sold.toLocaleString('es-PY')}` : 'Sin ventas'}{!readOnly && !!row.value && <span className="block">Al costo: {money(row.value)}</span>}</p>
  </>;
}

/** Botellas y bolsas por presentación. Cargar o corregir una usa el mismo formulario y el mismo historial que los perfumes. */
export default function SupplyStock({ rows, readOnly, busy, openCode, onToggle, onSaveCount, children }: {
  rows: SupplyRow[]; readOnly: boolean;
  /** Se está guardando un movimiento. */
  busy: boolean;
  /** Código con el formulario abierto; `children` es ese formulario. */
  openCode?: string; onToggle: (code: string) => void;
  onSaveCount: (moves: StockMove[]) => Promise<void>; children?: React.ReactNode;
}) {
  const [counts, setCounts] = useState<Record<string, { value: string; at: number }> | null>(null);
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const sizes = [...new Set(rows.map((row) => row.size))];
  const total = rows.reduce((sum, row) => sum + (row.value ?? 0), 0);
  const filled = Object.entries(counts ?? {}).filter(([, entry]) => entry.value.trim() !== '');
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const moves: StockMove[] = [];
    for (const [code, entry] of filled) {
      const amount = parseAmount(code, entry.value);
      if (amount === null) { setError(`${stockLabel(code)}: ${badAmount(code)}`); return; }
      const move: StockMove = { id: `STOCK-${crypto.randomUUID()}`, code, kind: 'conteo', ml: amount, notes: '', ageMs: Math.max(0, Date.now() - entry.at) };
      const issue = validateStockMove(move);
      if (issue) { setError(`${stockLabel(code)}: ${issue}`); return; }
      moves.push(move);
    }
    setSaving(true); setError('');
    try { await onSaveCount(moves); setCounts(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el conteo.'); }
    finally { setSaving(false); }
  };
  const cell = (row: SupplyRow) => {
    if (counts) return <label key={row.code} className="block min-w-0"><span className="block text-[11px] font-semibold text-zinc-500">{KIND[row.kind]}</span>
      <input type="text" inputMode="numeric" enterKeyHint="next" autoComplete="off" data-count aria-label={`Unidades de ${stockLabel(row.code)}`} disabled={saving} className={`${inputClass} mt-1 tabular-nums`} value={counts[row.code]?.value ?? ''} onKeyDown={nextCountField} onChange={(e) => { setError(''); setCounts({ ...counts, [row.code]: { value: e.target.value, at: Date.now() } }); }} />
      <span className="mt-1 block text-[11px] text-zinc-500">{counts[row.code]?.value.trim() ? <Reading code={row.code} text={counts[row.code].value} /> : `Ahora: ${row.units === null ? 'sin cargar' : row.units.toLocaleString('es-PY')}`}</span></label>;
    return <div key={row.code} className={`flex min-w-0 flex-col rounded-lg px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${row.units !== null && row.units < LOW_UNITS ? 'bg-red-50' : 'bg-zinc-50'} ${openCode === row.code ? 'ring-2 ring-aura-gold' : ''}`}>
      <div className="min-w-0"><p className="text-[11px] font-semibold text-zinc-500">{KIND[row.kind]}</p><Units row={row} readOnly={readOnly} /></div>
      {!readOnly && <button type="button" aria-expanded={openCode === row.code} aria-label={`Cargar o corregir ${stockLabel(row.code)}`} disabled={busy} className="mt-auto min-h-11 shrink-0 self-start text-left text-[11px] font-semibold sm:mt-0 sm:self-center text-zinc-700 underline" onClick={() => onToggle(row.code)}>Cargar o corregir</button>}
    </div>;
  };
  const list = <ul className="mt-4 divide-y divide-zinc-100 border-t border-zinc-200">{sizes.map((size) => <li key={size} className="py-3">
    <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-[5rem_1fr_1fr]"><h5 className="col-span-2 text-sm font-semibold sm:col-span-1 sm:pt-2">{size.replace(' ML', ' ml')}</h5>{rows.filter((row) => row.size === size).map(cell)}</div>
    {!counts && rows.some((row) => row.size === size && row.code === openCode) && <div className="mt-3"><p className="mb-2 text-xs font-semibold text-zinc-900">Cargar o corregir: {stockLabel(openCode!)}</p>{children}</div>}
  </li>)}</ul>;
  return <section aria-labelledby="botellas-y-bolsas" className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div><h4 id="botellas-y-bolsas" className="text-sm font-semibold">Botellas y bolsas</h4><p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-500">{counts ? 'Escribí cuántas hay de cada una. Las que dejes vacías no cambian. Antes de contar, cargá las ventas que falten.' : 'Cada frasco vendido descuenta una botella y una bolsa de su presentación, como en Costos; los testers, no. Si se terminan, la venta se guarda igual.'}</p>
        {!readOnly && !counts && total > 0 && <p className="mt-2 text-xs text-zinc-500">Valor al costo: <strong className="tabular-nums text-zinc-900">{money(total)}</strong></p>}</div>
      {!readOnly && !counts && <button type="button" disabled={busy} className={`${secondaryClass} shrink-0`} onClick={() => { setError(''); setCounts({}); }}><ClipboardCheck size={15} />Contar botellas y bolsas</button>}
    </div>
    {counts ? <form onSubmit={save} aria-label="Conteo de botellas y bolsas">{list}
      {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
      <div className="mt-3 flex justify-end gap-2"><button type="button" disabled={saving} className={secondaryClass} onClick={() => { setCounts(null); setError(''); }}>Cancelar</button><button type="submit" disabled={saving || !filled.length} className={primaryClass}>{saving && <Loader2 size={14} className="animate-spin" />}{saving ? 'Guardando…' : 'Guardar conteo'}</button></div>
    </form> : list}
  </section>;
}
