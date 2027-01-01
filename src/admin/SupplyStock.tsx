import React, { useState } from 'react';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { LOW_UNITS, parseAmount, stockLabel, validateStockMove, type StockMove, type SupplyKind, type SupplyRow } from '../lib/stock';
import { inputClass, money, primaryClass, secondaryClass } from './ErpForms';
import { Reading, badAmount, nextCountField } from './StockMoveForm';

const KIND: Record<SupplyKind, { title: string; about: string; count: string }> = {
  BOTELLA: {
    title: 'Botellas',
    about: 'Cada frasco vendido descuenta una botella de su tamaño; los testers, no. Si se terminan, la venta se guarda igual.',
    count: 'Escribí cuántas hay de cada tamaño. Las que dejes vacías no cambian. Antes de contar, cargá las ventas que falten.',
  },
  BOLSA: {
    title: 'Bolsas',
    about: 'Una sola para todos los tamaños. Cada venta descuenta las que indiques en «Bolsas que lleva». Si se terminan, la venta se guarda igual.',
    count: 'Escribí cuántas bolsas hay en total. Antes de contar, cargá las ventas que falten.',
  },
};
const cellLabel = (row: SupplyRow) => row.size ? row.size.replace(' ML', ' ml') : 'Todos los tamaños';

function Units({ row, readOnly }: { row: SupplyRow; readOnly: boolean }) {
  if (row.units === null) return <p className="mt-0.5 text-sm text-zinc-500">Sin cargar</p>;
  const low = row.units < LOW_UNITS;
  return <>
    <p className={`mt-0.5 text-lg font-semibold leading-tight tabular-nums ${low ? 'text-red-700' : 'text-zinc-900'}`}>{row.units.toLocaleString('es-PY')}</p>
    {low && <p className="mt-0.5 text-[11px] font-semibold text-red-700">{row.units < 0 ? 'En negativo: hay que contarlas' : 'Hay que reponer'}</p>}
    <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500 tabular-nums">{row.sold > 0 ? `Vendidas: ${row.sold.toLocaleString('es-PY')}` : 'Sin ventas'}{!readOnly && !!row.value && <span className="block">Al costo: {money(row.value)}</span>}</p>
  </>;
}

/** Botellas, por presentación, o bolsas. Cargar o corregir usa el mismo formulario y el mismo historial que los perfumes. */
export default function SupplyStock({ kind, rows, readOnly, busy, openCode, onToggle, onSaveCount, children }: {
  kind: SupplyKind; rows: SupplyRow[]; readOnly: boolean;
  /** Se está guardando un movimiento. */
  busy: boolean;
  /** Código con el formulario abierto; `children` es ese formulario. */
  openCode?: string; onToggle: (code: string) => void;
  onSaveCount: (moves: StockMove[]) => Promise<void>; children?: React.ReactNode;
}) {
  const [counts, setCounts] = useState<Record<string, { value: string; at: number }> | null>(null);
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const { title, about, count } = KIND[kind]; const name = title.toLocaleLowerCase('es'); const headingId = `stock-${name}`;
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
    if (counts) return <label key={row.code} className="block min-w-0"><span className="block text-[11px] font-semibold text-zinc-500">{cellLabel(row)}</span>
      <input type="text" inputMode="numeric" enterKeyHint="next" autoComplete="off" data-count aria-label={`Unidades: ${stockLabel(row.code)}`} disabled={saving} className={`${inputClass} mt-1 tabular-nums`} value={counts[row.code]?.value ?? ''} onKeyDown={nextCountField} onChange={(e) => { setError(''); setCounts({ ...counts, [row.code]: { value: e.target.value, at: Date.now() } }); }} />
      <span className="mt-1 block text-[11px] text-zinc-500">{counts[row.code]?.value.trim() ? <Reading code={row.code} text={counts[row.code].value} /> : `Ahora: ${row.units === null ? 'sin cargar' : row.units.toLocaleString('es-PY')}`}</span></label>;
    return <div key={row.code} className={`flex min-w-0 flex-col rounded-lg px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${row.units !== null && row.units < LOW_UNITS ? 'bg-red-50' : 'bg-zinc-50'} ${openCode === row.code ? 'ring-2 ring-aura-gold' : ''}`}>
      <div className="min-w-0"><p className="text-xs font-semibold text-zinc-700">{cellLabel(row)}</p><Units row={row} readOnly={readOnly} /></div>
      {!readOnly && <button type="button" aria-expanded={openCode === row.code} aria-label={`Cargar o corregir ${stockLabel(row.code)}`} disabled={busy} className="mt-auto min-h-11 shrink-0 self-start text-left text-[11px] font-semibold sm:mt-0 sm:self-center text-zinc-700 underline" onClick={() => onToggle(row.code)}>Cargar o corregir</button>}
    </div>;
  };
  const list = <div className="mt-4 border-t border-zinc-200 pt-3">
    <div className={`grid gap-3 ${kind === 'BOTELLA' ? 'grid-cols-2' : 'sm:grid-cols-2'}`}>{rows.map(cell)}</div>
    {!counts && openCode && rows.some((row) => row.code === openCode) && <div className="mt-3"><p className="mb-2 text-xs font-semibold text-zinc-900">Cargar o corregir: {stockLabel(openCode)}</p>{children}</div>}
  </div>;
  return <section aria-labelledby={headingId} className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div><h4 id={headingId} className="text-sm font-semibold">{title}</h4><p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-500">{counts ? count : about}</p>
        {!readOnly && !counts && total > 0 && <p className="mt-2 text-xs text-zinc-500">Valor al costo: <strong className="tabular-nums text-zinc-900">{money(total)}</strong></p>}</div>
      {!readOnly && !counts && <button type="button" disabled={busy} className={`${secondaryClass} shrink-0`} onClick={() => { setError(''); setCounts({}); }}><ClipboardCheck size={15} />Contar {name}</button>}
    </div>
    {counts ? <form onSubmit={save} aria-label={`Conteo de ${name}`}>{list}
      {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
      <div className="mt-3 flex justify-end gap-2"><button type="button" disabled={saving} className={secondaryClass} onClick={() => { setCounts(null); setError(''); }}>Cancelar</button><button type="submit" disabled={saving || !filled.length} className={primaryClass}>{saving && <Loader2 size={14} className="animate-spin" />}{saving ? 'Guardando…' : 'Guardar conteo'}</button></div>
    </form> : list}
  </section>;
}
