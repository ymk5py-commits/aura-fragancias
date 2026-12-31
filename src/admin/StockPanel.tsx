'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ClipboardCheck, Loader2, PackageOpen, Search } from 'lucide-react';
import type { Perfume } from '../types';
import { paraguayDate, type SaleSize } from '../lib/sales';
import { MAX_COUNT_AGE_MS, MAX_STOCK_ML, bottles, lowReason, lowStock, parseMl, saleValues, stockRows, stockTotals, validateStockMove, type LowStock, type StockKind, type StockMove, type StockMoveView, type StockRow } from '../lib/stock';
import { inputClass, money, primaryClass, secondaryClass } from './ErpForms';
import LowStockAlert from './LowStockAlert';
import StockHistory from './StockHistory';
import { useStock, type SubscribeStock } from './useStock';

const ml = (n: number) => `${n.toLocaleString('es-PY')} ml`;
const sizeLabel = (size: SaleSize) => size.replace(' ML', ' ml');
const units = (n: number) => `${n.toLocaleString('es-PY')} ${n === 1 ? 'frasco' : 'frascos'}`;
const newId = () => `STOCK-${crypto.randomUUID()}`;
const countedOn = (row: StockRow) => row.countedAt ? paraguayDate(Date.parse(row.countedAt)).split('-').reverse().join('/') : row.ml === null ? '—' : 'Sin conteo';
type LowMap = Map<string, LowStock>;
const filters = {
  todos: { label: 'Todos los códigos', match: () => true },
  reponer: { label: 'Para reponer', match: (row: StockRow, low: LowMap) => low.has(row.code) },
  'con-stock': { label: 'Con stock', match: (row: StockRow) => (row.ml ?? 0) > 0 },
  'sin-stock': { label: 'En cero o negativo', match: (row: StockRow) => row.ml !== null && row.ml <= 0 },
  'sin-cargar': { label: 'Sin cargar', match: (row: StockRow) => row.ml === null },
} as const;
type Filter = keyof typeof filters;

const BAD_ML = 'Escribí los mililitros con números, por ejemplo 310,7 o 1000.';

/** Conteo a medio hacer: lo anotado y cuándo se anotó cada código. */
type CountDraft = Record<string, { value: string; at: number }>;
const DRAFT_KEY = 'aura-conteo-stock';
/** Contar todo el catálogo lleva rato: cambiar de sección o recargar la página no borra lo anotado. */
function readDraft(): CountDraft | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as CountDraft | null;
    const recent = Object.entries(stored ?? {}).filter(([, entry]) => typeof entry?.value === 'string' && entry.value.trim() && Date.now() - entry.at < MAX_COUNT_AGE_MS);
    return recent.length ? Object.fromEntries(recent) : null;
  } catch { return null; }
}
function writeDraft(draft: CountDraft | null) {
  try { if (draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); else sessionStorage.removeItem(DRAFT_KEY); } catch { /* sin almacenamiento: el conteo sigue en pantalla */ }
}

function Level({ row, readOnly, low }: { row: StockRow; readOnly: boolean; low?: LowStock }) {
  if (row.ml === null) return <span className="text-zinc-400 font-normal">Sin cargar</span>;
  return <span className={row.ml < 0 || low ? 'text-red-700' : row.ml === 0 ? 'text-zinc-400' : 'text-zinc-900'}>{ml(row.ml)}{row.ml < 0 && !low && <span className="block text-[11px] font-normal">{readOnly ? 'Falta contarlo' : 'Volvé a contarlo'}</span>}</span>;
}

/** Marca de un código para reponer, con el motivo en palabras: el color solo no alcanza. */
const LowTag = ({ low }: { low?: LowStock }) => low ? <span className="mt-0.5 block text-[11px] font-semibold text-red-700">Reponer: <span className="font-normal">{lowReason(low).replace(/^\p{Lu}/u, (letter) => letter.toLocaleLowerCase())}</span></span> : null;

/** Lo que se va a guardar, como lo lee el panel: un punto de más o de menos se ve antes de guardar. */
function Reading({ text }: { text: string }) {
  const amount = parseMl(text);
  if (amount === null) return <span className="text-red-700">No se entiende: probá 310,7</span>;
  if (amount > MAX_STOCK_ML) return <span className="text-red-700">Máximo: {ml(MAX_STOCK_ML)}</span>;
  return <span className="font-semibold text-zinc-700">Se guarda: {ml(amount)}</span>;
}

interface MoveDraft { /** El mismo id al reintentar: el servidor no lo carga dos veces. */ id: string; code: string; kind: StockKind; amount: string; notes: string }

/** Entrada o salida de un código, en su mismo renglón. El borrador vive en el panel: la tabla y la lista del celular muestran el mismo. */
function MoveForm({ draft, busy, error, onChange, onSubmit, onClose }: { draft: MoveDraft; busy: boolean; error: string; onChange: (draft: MoveDraft) => void; onSubmit: () => void; onClose: () => void }) {
  return <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} aria-label={`Movimiento de ${draft.code}`} className="grid gap-3 rounded-lg bg-zinc-50 p-3 text-left sm:grid-cols-[10rem_8rem_1fr_auto_auto] sm:items-end">
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Movimiento</span><select disabled={busy} className={inputClass} value={draft.kind} onChange={(e) => onChange({ ...draft, kind: e.target.value as StockKind })}><option value="entrada">Entrada</option><option value="salida">Salida</option></select></label>
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Mililitros</span><input autoFocus required disabled={busy} type="text" inputMode="decimal" autoComplete="off" className={`${inputClass} tabular-nums`} value={draft.amount} onChange={(e) => onChange({ ...draft, amount: e.target.value })} /></label>
    {draft.amount.trim() && <p className="text-[11px] sm:order-last sm:col-span-5"><Reading text={draft.amount} /></p>}
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Nota (opcional)</span><input maxLength={300} disabled={busy} className={inputClass} placeholder={draft.kind === 'entrada' ? 'Ej.: preparé 1 litro' : 'Ej.: muestras, pérdida'} value={draft.notes} onChange={(e) => onChange({ ...draft, notes: e.target.value })} /></label>
    <button type="submit" disabled={busy || !draft.amount.trim()} className={primaryClass}>{busy && <Loader2 size={14} className="animate-spin" />}Guardar</button>
    <button type="button" disabled={busy} className={secondaryClass} onClick={onClose}>Cancelar</button>
    {error && <p role="alert" className="sm:order-last sm:col-span-5 text-xs text-red-700">{error}</p>}
  </form>;
}

export default function StockPanel({ products, costPerMl, prices, readOnly = false, initialFilter = 'todos', subscribe, onSave, onEditMove, onDeleteMove }: {
  products: Pick<Perfume, 'code' | 'name' | 'visible'>[];
  /** Costo del líquido por ml, de la receta de Costos. */
  costPerMl: number;
  /** Precio de venta de cada presentación de Caja. */
  prices: Record<SaleSize, number>;
  /** Cuenta de Caja: ve los ml, sin valorizado ni carga. */
  readOnly?: boolean;
  /** Con qué filtro se abre: desde el aviso de Resumen, solo lo que hay que reponer. */
  initialFilter?: Filter;
  subscribe: SubscribeStock; onSave: (moves: StockMove[]) => Promise<void>;
  /** Corregir o borrar lo ya cargado. */
  onEditMove: (move: StockMove, changes: StockMoveView) => Promise<void>; onDeleteMove: (move: StockMove) => Promise<void>;
}) {
  const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [query, setQuery] = useState(''); const [filter, setFilter] = useState<Filter>(initialFilter);
  const [counts, setCounts] = useState<CountDraft | null>(() => readOnly ? null : readDraft()); const [busy, setBusy] = useState(false);
  const [move, setMove] = useState<MoveDraft | null>(null); const [moveBusy, setMoveBusy] = useState(false); const [moveError, setMoveError] = useState('');
  const [saved, setSaved] = useState(0); // al guardar se vuelve a leer, sin depender del aviso en tiempo real
  const { data, error: loadError } = useStock(subscribe, saved);
  useEffect(() => { if (!readOnly) writeDraft(counts); }, [counts, readOnly]);
  const rows = useMemo(() => data ? stockRows({ products, ...data, costPerMl }) : [], [products, data, costPerMl]);
  const totals = useMemo(() => stockTotals(rows), [rows]);
  const lowList = useMemo(() => data ? lowStock({ rows, products, sales: data.sales, today: paraguayDate() }) : [], [rows, products, data]);
  const low: LowMap = useMemo(() => new Map(lowList.map((item) => [item.code, item])), [lowList]);
  // La lista queda debajo de los totales: al pedir solo lo que hay que reponer, se muestra directo.
  const listRef = useRef<HTMLDivElement>(null); const loaded = data !== null;
  useEffect(() => { if (loaded && filter === 'reponer') listRef.current?.scrollIntoView({ block: 'start' }); }, [loaded, filter]);
  const values = useMemo(() => readOnly ? [] : saleValues(rows, prices), [rows, prices, readOnly]);
  const text = query.toLocaleLowerCase().trim();
  const counting = counts !== null;
  const visible = rows.filter((row) => row.code === move?.code || ((counting || filters[filter].match(row, low)) && (!text || row.code.toLocaleLowerCase().includes(text) || row.name.toLocaleLowerCase().includes(text))));
  if (!counting && filter === 'reponer') { const order = [...low.keys()]; visible.sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)); }
  const filled = Object.entries(counts ?? {}).filter(([, entry]) => entry.value.trim() !== '');
  const saveCounts = async (event: React.FormEvent) => {
    event.preventDefault();
    const moves: StockMove[] = [];
    for (const [code, entry] of filled) {
      const amount = parseMl(entry.value);
      if (amount === null) { setError(`${code}: ${BAD_ML}`); return; }
      const move: StockMove = { id: newId(), code, kind: 'conteo', ml: amount, notes: '', ageMs: Math.max(0, Date.now() - entry.at) };
      const issue = validateStockMove(move);
      if (issue) { setError(`${code}: ${issue}`); return; }
      moves.push(move);
    }
    setBusy(true); setError('');
    try { await onSave(moves); setSaved((n) => n + 1); setCounts(null); setMessage(`Conteo guardado: ${moves.length} ${moves.length === 1 ? 'código' : 'códigos'}.`); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el conteo.'); }
    finally { setBusy(false); }
  };
  // Enter pasa al código siguiente: guardar es solo con el botón.
  const nextField = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const fields = [...event.currentTarget.form!.querySelectorAll<HTMLInputElement>('input[data-count]')];
    const next = fields[fields.indexOf(event.currentTarget) + 1];
    if (next) next.focus(); else event.currentTarget.blur();
  };
  // El navegador da por visible un campo tapado por el encabezado o por la barra de guardar.
  const showWhole = (event: React.FocusEvent<HTMLInputElement>) => event.currentTarget.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  const cancelCount = () => {
    if (filled.length && !confirm(`¿Descartar el conteo sin guardar? Se pierde lo que anotaste (${filled.length} ${filled.length === 1 ? 'código' : 'códigos'}).`)) return;
    setCounts(null); setError('');
  };
  const toggleMove = (code: string) => { setMoveError(''); setMove(move?.code === code ? null : { id: newId(), code, kind: 'entrada', amount: '', notes: '' }); };
  const editMove = (draft: MoveDraft) => { setMoveError(''); setMove(draft); };
  const saveMove = async () => {
    if (!move) return;
    const amount = parseMl(move.amount);
    if (amount === null) { setMoveError(BAD_ML); return; }
    const entry: StockMove = { id: move.id, code: move.code, kind: move.kind, ml: amount, notes: move.notes.trim() };
    const issue = validateStockMove(entry);
    if (issue) { setMoveError(issue); return; }
    setMoveBusy(true); setMoveError('');
    try { await onSave([entry]); setMove(null); setMessage(`${entry.kind === 'entrada' ? 'Entrada' : 'Salida'} de ${ml(entry.ml)} en ${entry.code} guardada.`); }
    catch (e) { setMoveError(e instanceof Error ? e.message : 'No se pudo guardar el movimiento.'); }
    finally { setMoveBusy(false); setSaved((n) => n + 1); } // también si falló: pudo guardarse y perderse la respuesta
  };
  // Al terminar se vuelve a leer, también si falló: pudo guardarse y perderse la respuesta, o haberlo cambiado otra persona.
  const editMoveSaved = async (target: StockMove, changes: StockMoveView) => {
    try { await onEditMove(target, changes); setMessage(`Movimiento de ${target.code} corregido.`); } finally { setSaved((n) => n + 1); }
  };
  const deleteMoveSaved = async (target: StockMove) => {
    try { await onDeleteMove(target); setMessage(`Movimiento de ${target.code} borrado.`); } finally { setSaved((n) => n + 1); }
  };
  const history = (code: string) => <StockHistory code={code} data={data!} onEdit={editMoveSaved} onDelete={deleteMoveSaved} />;
  const startCount = () => { setCounts({}); setMove(null); setMessage(''); setError(''); };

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
      <div><h3 className="font-luxury text-xl font-semibold">Stock por código</h3><p className="max-w-2xl text-xs leading-relaxed text-zinc-500 mt-1">Baja con cada venta de Caja posterior al último conteo; los testers no descuentan. Sin stock, la venta no se guarda. Anular una de esas ventas devuelve los mililitros.{!readOnly && ' Si cambia una venta anterior al conteo, corregilo con «Cargar o corregir».'}</p></div>
      {!readOnly && !counting && <button type="button" disabled={moveBusy} className={`${primaryClass} shrink-0`} onClick={startCount}><ClipboardCheck size={15} />Cargar conteo</button>}
    </div>
    {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex justify-between gap-3">{message}<button type="button" onClick={() => setMessage('')} aria-label="Cerrar aviso">×</button></div>}
    {loadError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">No se pudo actualizar el stock: lo que ves puede estar atrasado. {loadError}</p>}
    {!counting && <LowStockAlert low={lowList} action={filter === 'reponer' ? 'Ver todos los códigos' : 'Ver solo esos'} onAction={() => setFilter(filter === 'reponer' ? 'todos' : 'reponer')} />}
    {!counting && <div className={`grid grid-cols-2 gap-3 ${readOnly ? 'md:grid-cols-3' : 'lg:grid-cols-4'}`}>{cards.map((card) => <section key={card.label} className={`rounded-xl border p-5 ${card.accent ? 'bg-aura-ink text-white border-aura-ink' : 'bg-white border-zinc-200'}`}><p className={`text-[11px] font-semibold ${card.accent ? 'text-white/70' : 'text-zinc-500'}`}>{card.label}</p><p className={`text-xl sm:text-2xl font-luxury font-semibold mt-3 tabular-nums ${card.accent ? 'text-aura-gold' : 'text-zinc-900'}`}>{card.value}</p><p className={`text-[11px] mt-2 ${card.accent ? 'text-white/70' : 'text-zinc-500'}`}>{card.hint}</p></section>)}</div>}
    {!counting && values.length > 0 && totals.withStock > 0 && <section aria-labelledby="valor-de-venta" className="rounded-xl border border-zinc-200 bg-white p-5">
      <h4 id="valor-de-venta" className="text-sm font-semibold">Valor de venta</h4>
      <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-500">Lo que se cobraría si todo el stock se envasa en una sola presentación, al precio actual y con frascos enteros de cada código. Son alternativas: no se suman.</p>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-6 lg:grid-cols-4">{values.map((option) => <div key={option.size} className="border-t border-zinc-200 pt-3">
        <dt className="text-[11px] font-semibold text-zinc-500">Todo en {sizeLabel(option.size)}</dt>
        <dd className="mt-1 whitespace-nowrap text-base font-semibold tabular-nums text-zinc-900 sm:text-xl">{money(option.value)}</dd>
        <dd className="mt-1 text-[11px] leading-relaxed text-zinc-500 tabular-nums">{units(option.units)} a {money(option.price)}<br />Sobran {ml(option.leftMl)}</dd>
      </div>)}</dl>
    </section>}
    {!counting && totals.negative > 0 && <p className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">{totals.negative === 1 ? 'Hay 1 código en negativo' : `Hay ${totals.negative} códigos en negativo`}: se vendió más de lo cargado. {readOnly ? 'Avisale a una administradora para que lo vuelva a contar.' : 'Volvé a contar o cargá la entrada que falta. No restan del valorizado.'}</p>}
    {rows.length > 0 && totals.missing === rows.length && !counting && <section className="rounded-xl border border-zinc-200 bg-white p-6 text-center"><PackageOpen size={28} className="mx-auto mb-3 text-zinc-300" /><p className="text-sm font-medium">Todavía no hay stock cargado</p><p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-zinc-500">{readOnly ? 'Una administradora tiene que cargar el primer conteo.' : 'Cargá una vez los mililitros que tenés de cada código. Desde ahí, cada venta los descuenta.'}</p></section>}
    <div ref={listRef} className="flex scroll-mt-40 flex-wrap gap-2">
      <div className="relative flex-1 min-w-40"><Search size={15} className="absolute top-3 left-3 text-zinc-400" /><input aria-label="Buscar en stock" className={`${inputClass} pl-9`} placeholder="Código o fragancia…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      {!counting && <select aria-label="Filtrar stock" className={`${inputClass} sm:!w-auto`} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>{Object.entries(filters).map(([key, option]) => <option key={key} value={key}>{option.label}{key === 'reponer' && lowList.length > 0 ? ` (${lowList.length})` : ''}</option>)}</select>}
    </div>

    {counting ? <form onSubmit={saveCounts} className="rounded-xl border border-zinc-200 bg-white">
      <p className="border-b border-zinc-100 px-4 py-3 text-xs leading-relaxed text-zinc-500">Escribí los mililitros que hay de cada código, con decimales si los tenés (310,7 o 310.7). Los que dejes vacíos no cambian. Antes de contar, cargá las ventas que falten: el conteo reemplaza el stock anterior. Lo que se venda mientras contás se descuenta solo.</p>
      <ul className="divide-y divide-zinc-100">{visible.map((row) => <li key={row.code}><label className="flex items-center justify-between gap-3 px-4 py-2.5"><span className="min-w-0"><span className="block truncate text-sm font-medium">{row.name || 'Fuera del catálogo'}</span><span className="block text-[11px] text-zinc-500">{row.code} · {counts[row.code]?.value.trim() ? <Reading text={counts[row.code].value} /> : <>Ahora: {row.ml === null ? 'sin cargar' : ml(row.ml)}</>}</span></span><span className="flex shrink-0 items-center gap-2"><input type="text" inputMode="decimal" enterKeyHint="next" autoComplete="off" data-count aria-label={`Mililitros de ${row.code}`} className={`${inputClass} !w-28 scroll-mt-40 scroll-mb-32 text-right tabular-nums`} value={counts[row.code]?.value ?? ''} disabled={busy} onKeyDown={nextField} onFocus={showWhole} onChange={(e) => { setError(''); setCounts({ ...counts, [row.code]: { value: e.target.value, at: Date.now() } }); }} /><span className="text-xs text-zinc-500">ml</span></span></label></li>)}</ul>
      {visible.length === 0 && <p className="px-5 py-12 text-center text-sm text-zinc-500">No hay coincidencias. Probá con otro nombre o código.</p>}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-zinc-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p className="text-xs text-zinc-500">{error ? <span role="alert" className="text-red-700">{error}</span> : `${filled.length} ${filled.length === 1 ? 'código completado' : 'códigos completados'}`}</p>
        <div className="flex gap-2"><button type="button" disabled={busy} className={secondaryClass} onClick={cancelCount}>Cancelar</button><button type="submit" disabled={busy || !filled.length} className={primaryClass}>{busy && <Loader2 size={14} className="animate-spin" />}{busy ? 'Guardando…' : 'Guardar conteo'}</button></div>
      </div>
    </form> : <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
      <table className="hidden sm:table w-full text-left text-xs"><thead className="bg-zinc-50 text-zinc-500 text-[11px]"><tr><th className="py-3 pl-4 pr-2 font-semibold">Código</th><th className="px-2 py-3 font-semibold">Fragancia</th><th className="px-2 py-3 font-semibold text-right">Stock</th>{readOnly ? <><th className="px-4 py-3 font-semibold text-right">Vendido desde el conteo</th><th className="px-4 py-3 font-semibold">Último conteo</th></> : <><th className="px-2 py-3 font-semibold text-right whitespace-nowrap">Al costo</th>{values.map(({ size }) => <th key={size} className="px-2 py-3 font-semibold text-right whitespace-nowrap">En {sizeLabel(size)}</th>)}<th className="py-3 pl-2 pr-3"><span className="sr-only">Acciones</span></th></>}</tr></thead>
        <tbody>{visible.map((row) => <React.Fragment key={row.code}>
          <tr className={`border-t border-zinc-100 ${low.has(row.code) ? 'bg-red-50' : 'hover:bg-zinc-50'}`}><td className="py-3 pl-4 pr-2 font-semibold whitespace-nowrap">{row.code}</td><td className="px-2 py-3">{row.name || <span className="text-zinc-500">Fuera del catálogo</span>}<LowTag low={low.get(row.code)} /></td><td className="px-2 py-3 text-right text-sm font-semibold tabular-nums whitespace-nowrap"><Level row={row} readOnly={readOnly} low={low.get(row.code)} />{!readOnly && row.ml !== null && <span className="mt-0.5 block text-[11px] font-normal text-zinc-500">{row.soldMl > 0 ? `vendido: ${ml(row.soldMl)}` : row.countedAt ? `al ${countedOn(row)}` : 'sin ventas'}</span>}</td>{readOnly ? <><td className="px-4 py-3 text-right tabular-nums whitespace-nowrap text-zinc-500">{row.ml === null ? '—' : ml(row.soldMl)}</td><td className="px-4 py-3 whitespace-nowrap text-zinc-500">{countedOn(row)}</td></> : <><td className="px-2 py-3 text-right tabular-nums whitespace-nowrap text-zinc-500">{row.value === null ? '—' : money(row.value)}</td>{values.map(({ size, price }) => <td key={size} className="px-2 py-3 text-right tabular-nums whitespace-nowrap">{row.ml === null ? <span className="text-zinc-500">—</span> : <><span className={bottles(row.ml, size) ? 'font-semibold' : 'text-zinc-500'}>{money(bottles(row.ml, size) * price)}</span><span className="mt-0.5 block text-[11px] text-zinc-500">{units(bottles(row.ml, size))}</span></>}</td>)}<td className="py-2 pl-2 pr-3 text-right"><button type="button" aria-expanded={move?.code === row.code} aria-label={`Cargar o corregir ${row.code}`} className={`${secondaryClass} whitespace-nowrap !px-2.5`} disabled={moveBusy} onClick={() => toggleMove(row.code)}>Cargar o corregir</button></td></>}</tr>
          {move?.code === row.code && <tr><td colSpan={readOnly ? 5 : 5 + values.length} className="px-4 pb-4"><MoveForm draft={move} busy={moveBusy} error={moveError} onChange={editMove} onSubmit={saveMove} onClose={() => setMove(null)} />{history(row.code)}</td></tr>}
        </React.Fragment>)}</tbody></table>
      <ul className="sm:hidden divide-y divide-zinc-100">{visible.map((row) => <li key={row.code} className={`px-4 py-3.5 ${low.has(row.code) ? 'bg-red-50' : ''}`}>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{row.name || 'Fuera del catálogo'}</p><p className="mt-0.5 text-[11px] text-zinc-500">{row.code} · {row.countedAt ? `contado el ${countedOn(row)}` : row.ml === null ? 'nunca contado' : 'sin conteo'}</p><LowTag low={low.get(row.code)} /></div><p className="shrink-0 text-right text-sm font-semibold tabular-nums whitespace-nowrap"><Level row={row} readOnly={readOnly} low={low.get(row.code)} /></p></div>
        {!readOnly && <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-zinc-500"><span className="tabular-nums">{row.value === null ? 'Sin valorizar' : `Al costo: ${money(row.value)}`}</span><button type="button" aria-expanded={move?.code === row.code} aria-label={`Cargar o corregir ${row.code}`} className="min-h-11 font-semibold text-zinc-700 underline" disabled={moveBusy} onClick={() => toggleMove(row.code)}>Cargar o corregir</button></div>}
        {(row.ml ?? 0) > 0 && values.length > 0 && <dl aria-label={`Valor de venta de ${row.code}`} className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] tabular-nums">{values.map(({ size, price }) => <div key={size} className="flex flex-wrap justify-between gap-x-2"><dt className="text-zinc-500">{sizeLabel(size)} × {bottles(row.ml, size).toLocaleString('es-PY')}</dt><dd className="font-semibold text-zinc-700">{money(bottles(row.ml, size) * price)}</dd></div>)}</dl>}
        {move?.code === row.code && <><MoveForm draft={move} busy={moveBusy} error={moveError} onChange={editMove} onSubmit={saveMove} onClose={() => setMove(null)} />{history(row.code)}</>}
      </li>)}</ul>
      {visible.length === 0 && <p className="px-5 py-12 text-center text-sm text-zinc-500">{filter === 'reponer' && !text ? 'No hay perfumes para reponer.' : 'No hay coincidencias. Probá con otro nombre, código o filtro.'}</p>}
    </div>}
  </div>;
}
