'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ClipboardCheck, Loader2, PackageOpen, Search } from 'lucide-react';
import type { Perfume } from '../types';
import { paraguayDate } from '../lib/sales';
import { MAX_STOCK_ML, stockRows, stockTotals, validateStockMove, type StockKind, type StockMove, type StockRow, type StockSale } from '../lib/stock';
import { inputClass, money, primaryClass, secondaryClass } from './ErpForms';

export type StockData = { moves: StockMove[]; sales: StockSale[] };
export type SubscribeStock = (callback: (stock: StockData) => void, onError: (error: Error) => void) => Promise<() => void>;

const ml = (n: number) => `${n.toLocaleString('es-PY')} ml`;
const newId = () => `STOCK-${crypto.randomUUID()}`;
const countedOn = (row: StockRow) => row.countedAt ? paraguayDate(Date.parse(row.countedAt)).split('-').reverse().join('/') : row.ml === null ? '—' : 'Sin conteo';
const filters = {
  todos: { label: 'Todos los códigos', match: () => true },
  'con-stock': { label: 'Con stock', match: (row: StockRow) => (row.ml ?? 0) > 0 },
  'sin-stock': { label: 'En cero o negativo', match: (row: StockRow) => row.ml !== null && row.ml <= 0 },
  'sin-cargar': { label: 'Sin cargar', match: (row: StockRow) => row.ml === null },
} as const;
type Filter = keyof typeof filters;

function Level({ row }: { row: StockRow }) {
  if (row.ml === null) return <span className="text-zinc-400 font-normal">Sin cargar</span>;
  return <span className={row.ml < 0 ? 'text-red-700' : row.ml === 0 ? 'text-zinc-400' : 'text-zinc-900'}>{ml(row.ml)}{row.ml < 0 && <span className="block text-[11px] font-normal">Volvé a contarlo</span>}</span>;
}

/** Entrada o salida de un código, en su mismo renglón. */
function MoveForm({ row, onSave, onClose }: { row: StockRow; onSave: (move: StockMove) => Promise<void>; onClose: () => void }) {
  const [id] = useState(newId); // el mismo id al reintentar: el servidor no lo carga dos veces
  const [kind, setKind] = useState<StockKind>('entrada');
  const [amount, setAmount] = useState(''); const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const move: StockMove = { id, code: row.code, kind, ml: Number(amount), notes: notes.trim() };
    const issue = validateStockMove(move);
    if (issue) { setError(issue); return; }
    setBusy(true); setError('');
    try { await onSave(move); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el movimiento.'); setBusy(false); }
  };
  return <form onSubmit={submit} aria-label={`Movimiento de ${row.code}`} className="grid gap-3 rounded-lg bg-zinc-50 p-3 text-left sm:grid-cols-[10rem_8rem_1fr_auto_auto] sm:items-end">
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Movimiento</span><select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as StockKind)}><option value="entrada">Entrada</option><option value="salida">Salida</option></select></label>
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Mililitros</span><input autoFocus required type="number" inputMode="numeric" min="1" max={MAX_STOCK_ML} step="1" className={`${inputClass} tabular-nums`} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Nota (opcional)</span><input maxLength={300} className={inputClass} placeholder={kind === 'entrada' ? 'Ej.: preparé 1 litro' : 'Ej.: muestras, pérdida'} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
    <button type="submit" disabled={busy || !amount} className={primaryClass}>{busy && <Loader2 size={14} className="animate-spin" />}Guardar</button>
    <button type="button" disabled={busy} className={secondaryClass} onClick={onClose}>Cancelar</button>
    {error && <p role="alert" className="sm:col-span-5 text-xs text-red-700">{error}</p>}
  </form>;
}

export default function StockPanel({ products, costPerMl, readOnly = false, subscribe, onSave }: {
  products: Pick<Perfume, 'code' | 'name'>[];
  /** Costo del líquido por ml, de la receta de Costos. */
  costPerMl: number;
  /** Cuenta de Caja: ve los ml, sin valorizado ni carga. */
  readOnly?: boolean;
  subscribe: SubscribeStock; onSave: (moves: StockMove[]) => Promise<void>;
}) {
  const [data, setData] = useState<StockData | null>(null);
  const [loadError, setLoadError] = useState(''); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [query, setQuery] = useState(''); const [filter, setFilter] = useState<Filter>('todos');
  const [counts, setCounts] = useState<Record<string, string> | null>(null); const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [saved, setSaved] = useState(0); // al guardar se vuelve a leer, sin depender del aviso en tiempo real
  useEffect(() => {
    let cancelled = false; let unsubscribe: (() => void) | undefined;
    const fail = (e: unknown) => { if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e)); };
    void subscribe((next) => { if (!cancelled) { setData(next); setLoadError(''); } }, fail)
      .then((stop) => { if (cancelled) stop(); else unsubscribe = stop; }).catch(fail);
    return () => { cancelled = true; unsubscribe?.(); };
  }, [subscribe, saved]);
  const rows = useMemo(() => data ? stockRows({ products, ...data, costPerMl }) : [], [products, data, costPerMl]);
  const totals = useMemo(() => stockTotals(rows), [rows]);
  const text = query.toLocaleLowerCase().trim();
  const counting = counts !== null;
  const visible = rows.filter((row) => (counting || filters[filter].match(row)) && (!text || row.code.toLocaleLowerCase().includes(text) || row.name.toLocaleLowerCase().includes(text)));
  const filled = Object.entries(counts ?? {}).filter(([, value]) => value.trim() !== '');
  const saveCounts = async (event: React.FormEvent) => {
    event.preventDefault();
    const moves = filled.map(([code, value]): StockMove => ({ id: newId(), code, kind: 'conteo', ml: Number(value), notes: '' }));
    for (const move of moves) { const issue = validateStockMove(move); if (issue) { setError(`${move.code}: ${issue}`); return; } }
    setBusy(true); setError('');
    try { await onSave(moves); setSaved((n) => n + 1); setCounts(null); setMessage(`Conteo guardado: ${moves.length} ${moves.length === 1 ? 'código' : 'códigos'}.`); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el conteo.'); }
    finally { setBusy(false); }
  };
  const saveMove = async (move: StockMove) => {
    await onSave([move]);
    setSaved((n) => n + 1);
    setMessage(`${move.kind === 'entrada' ? 'Entrada' : 'Salida'} de ${ml(move.ml)} en ${move.code} guardada.`);
  };
  const startCount = () => { setCounts({}); setMoving(null); setMessage(''); setError(''); };

  if (loadError && !data) return <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800 flex gap-2"><AlertCircle size={18} className="shrink-0" />No se pudo cargar el stock. {loadError}</div>;
  if (!data) return <div className="flex items-center gap-2 text-sm text-zinc-500 py-12 justify-center"><Loader2 size={18} className="animate-spin" />Cargando stock…</div>;

  const cards = [
    ...(readOnly ? [] : [{ label: 'Stock valorizado', value: money(totals.value), hint: `Al costo del líquido: Gs. ${costPerMl.toLocaleString('es-PY', { maximumFractionDigits: 1 })} por ml`, accent: true }]),
    { label: 'Mililitros en stock', value: ml(totals.ml), hint: 'Perfume preparado, sin envasar', accent: false },
    { label: 'Códigos con stock', value: String(totals.withStock), hint: `De ${rows.length} códigos`, accent: false },
    { label: 'Sin cargar', value: String(totals.missing), hint: 'Nunca se contaron', accent: false },
  ];
  return <div className="space-y-5">
    <div className="flex flex-col sm:flex-row gap-3 justify-between sm:items-center">
      <div><h3 className="font-luxury text-xl font-semibold">Stock por código</h3><p className="text-xs text-zinc-500 mt-1">Baja solo con cada venta de Caja. Anular una venta devuelve los mililitros.</p></div>
      {!readOnly && !counting && <button type="button" className={primaryClass} onClick={startCount}><ClipboardCheck size={15} />Cargar conteo</button>}
    </div>
    {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex justify-between gap-3">{message}<button type="button" onClick={() => setMessage('')} aria-label="Cerrar aviso">×</button></div>}
    {loadError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">No se pudo actualizar el stock: lo que ves puede estar atrasado. {loadError}</p>}
    {!counting && <div className={`grid grid-cols-2 gap-3 ${readOnly ? 'md:grid-cols-3' : 'lg:grid-cols-4'}`}>{cards.map((card) => <section key={card.label} className={`rounded-xl border p-5 ${card.accent ? 'bg-aura-ink text-white border-aura-ink' : 'bg-white border-zinc-200'}`}><p className={`text-[11px] font-semibold ${card.accent ? 'text-white/70' : 'text-zinc-500'}`}>{card.label}</p><p className={`text-xl sm:text-2xl font-luxury font-semibold mt-3 tabular-nums ${card.accent ? 'text-aura-gold' : 'text-zinc-900'}`}>{card.value}</p><p className={`text-[11px] mt-2 ${card.accent ? 'text-white/70' : 'text-zinc-500'}`}>{card.hint}</p></section>)}</div>}
    {!counting && totals.negative > 0 && <p className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">{totals.negative === 1 ? 'Hay 1 código en negativo' : `Hay ${totals.negative} códigos en negativo`}: se vendió más de lo cargado. Volvé a contar o cargá la entrada que falta. No restan del valorizado.</p>}
    {rows.length > 0 && totals.missing === rows.length && !counting && <section className="rounded-xl border border-zinc-200 bg-white p-6 text-center"><PackageOpen size={28} className="mx-auto mb-3 text-zinc-300" /><p className="text-sm font-medium">Todavía no hay stock cargado</p><p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-zinc-500">{readOnly ? 'Una administradora tiene que cargar el primer conteo.' : 'Cargá una vez los mililitros que tenés de cada código. Desde ahí, cada venta los descuenta.'}</p></section>}
    <div className="flex flex-wrap gap-2">
      <div className="relative flex-1 min-w-40"><Search size={15} className="absolute top-3 left-3 text-zinc-400" /><input aria-label="Buscar en stock" className={`${inputClass} pl-9`} placeholder="Código o fragancia…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      {!counting && <select aria-label="Filtrar stock" className={`${inputClass} sm:!w-auto`} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>{Object.entries(filters).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}</select>}
    </div>

    {counting ? <form onSubmit={saveCounts} className="rounded-xl border border-zinc-200 bg-white">
      <p className="border-b border-zinc-100 px-4 py-3 text-xs leading-relaxed text-zinc-500">Escribí los mililitros que hay de cada código. Los que dejes vacíos no cambian. Antes de contar, cargá las ventas que falten: el conteo reemplaza el stock anterior.</p>
      <ul className="divide-y divide-zinc-100">{visible.map((row) => <li key={row.code}><label className="flex items-center justify-between gap-3 px-4 py-2.5"><span className="min-w-0"><span className="block truncate text-sm font-medium">{row.name || 'Fuera del catálogo'}</span><span className="block text-[11px] text-zinc-500">{row.code} · Ahora: {row.ml === null ? 'sin cargar' : ml(row.ml)}</span></span><span className="flex shrink-0 items-center gap-2"><input type="number" inputMode="numeric" min="0" max={MAX_STOCK_ML} step="1" aria-label={`Mililitros de ${row.code}`} className={`${inputClass} !w-28 text-right tabular-nums`} value={counts[row.code] ?? ''} disabled={busy} onChange={(e) => setCounts({ ...counts, [row.code]: e.target.value })} /><span className="text-xs text-zinc-500">ml</span></span></label></li>)}</ul>
      {visible.length === 0 && <p className="px-5 py-12 text-center text-sm text-zinc-500">No hay coincidencias. Probá con otro nombre o código.</p>}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-zinc-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p className="text-xs text-zinc-500">{error ? <span role="alert" className="text-red-700">{error}</span> : `${filled.length} ${filled.length === 1 ? 'código completado' : 'códigos completados'}`}</p>
        <div className="flex gap-2"><button type="button" disabled={busy} className={secondaryClass} onClick={() => { setCounts(null); setError(''); }}>Cancelar</button><button type="submit" disabled={busy || !filled.length} className={primaryClass}>{busy && <Loader2 size={14} className="animate-spin" />}{busy ? 'Guardando…' : 'Guardar conteo'}</button></div>
      </div>
    </form> : <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
      <table className="hidden sm:table w-full text-left text-xs"><thead className="bg-zinc-50 text-zinc-500 text-[11px]"><tr><th className="px-4 py-3 font-semibold">Código</th><th className="px-4 py-3 font-semibold">Fragancia</th><th className="px-4 py-3 font-semibold text-right">Stock</th><th className="px-4 py-3 font-semibold text-right">Vendido desde el conteo</th><th className="px-4 py-3 font-semibold">Último conteo</th>{!readOnly && <><th className="px-4 py-3 font-semibold text-right">Valorizado</th><th className="px-4 py-3"><span className="sr-only">Acciones</span></th></>}</tr></thead>
        <tbody>{visible.map((row) => <React.Fragment key={row.code}>
          <tr className="border-t border-zinc-100 hover:bg-zinc-50"><td className="px-4 py-3 font-semibold whitespace-nowrap">{row.code}</td><td className="px-4 py-3">{row.name || <span className="text-zinc-500">Fuera del catálogo</span>}</td><td className="px-4 py-3 text-right text-sm font-semibold tabular-nums whitespace-nowrap"><Level row={row} /></td><td className="px-4 py-3 text-right tabular-nums whitespace-nowrap text-zinc-500">{row.ml === null ? '—' : ml(row.soldMl)}</td><td className="px-4 py-3 whitespace-nowrap text-zinc-500">{countedOn(row)}</td>{!readOnly && <><td className="px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap">{row.value === null ? '—' : money(row.value)}</td><td className="px-4 py-2 text-right"><button type="button" aria-expanded={moving === row.code} aria-label={`Entrada o salida de ${row.code}`} className={`${secondaryClass} whitespace-nowrap`} onClick={() => setMoving(moving === row.code ? null : row.code)}>Entrada / salida</button></td></>}</tr>
          {moving === row.code && <tr><td colSpan={7} className="px-4 pb-4"><MoveForm row={row} onSave={saveMove} onClose={() => setMoving(null)} /></td></tr>}
        </React.Fragment>)}</tbody></table>
      <ul className="sm:hidden divide-y divide-zinc-100">{visible.map((row) => <li key={row.code} className="px-4 py-3.5">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{row.name || 'Fuera del catálogo'}</p><p className="mt-0.5 text-[11px] text-zinc-500">{row.code} · {row.countedAt ? `contado el ${countedOn(row)}` : row.ml === null ? 'nunca contado' : 'sin conteo'}</p></div><p className="shrink-0 text-right text-sm font-semibold tabular-nums whitespace-nowrap"><Level row={row} /></p></div>
        {!readOnly && <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-zinc-500"><span className="tabular-nums">{row.value === null ? 'Sin valorizar' : money(row.value)}</span><button type="button" aria-expanded={moving === row.code} aria-label={`Entrada o salida de ${row.code}`} className="min-h-11 font-semibold text-zinc-700 underline" onClick={() => setMoving(moving === row.code ? null : row.code)}>Entrada / salida</button></div>}
        {moving === row.code && <MoveForm row={row} onSave={saveMove} onClose={() => setMoving(null)} />}
      </li>)}</ul>
      {visible.length === 0 && <p className="px-5 py-12 text-center text-sm text-zinc-500">No hay coincidencias. Probá con otro nombre, código o filtro.</p>}
    </div>}
  </div>;
}
