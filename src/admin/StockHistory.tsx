import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { levelOf, parseMl, stockCode, validateStockMove, type StockKind, type StockMove, type StockMoveView } from '../lib/stock';
import { inputClass, primaryClass, secondaryClass } from './ErpForms';
import type { StockData } from './useStock';

const SHOWN = 6;
const KIND: Record<StockKind, string> = { conteo: 'Conteo', entrada: 'Entrada', salida: 'Salida' };
const ml = (n: number) => `${n.toLocaleString('es-PY')} ml`;
const time = (move: StockMove) => Date.parse(String(move.createdAt ?? '')) || 0;
const when = (move: StockMove) => new Date(time(move)).toLocaleString('es-PY', { timeZone: 'America/Asuncion', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** Qué le pasa al stock con el cambio, para decidir antes de guardar. */
function effect(from: number | null, to: number | null) {
  if (to === null) return 'El código queda sin stock cargado y no se puede vender hasta contarlo.';
  if (from === to) return `El stock no cambia: sigue en ${ml(to)}.`;
  return `El stock pasa de ${from === null ? 'sin cargar' : ml(from)} a ${ml(to)}.${to < 0 ? ' Queda en negativo: hay que contarlo.' : ''}`;
}

type Draft = { id: string; kind: StockKind; amount: string; notes: string };

/** Lo que se cargó de un código, para corregir o borrar lo que se anotó mal. */
export default function StockHistory({ code, data, onEdit, onDelete }: {
  code: string; data: StockData;
  onEdit: (move: StockMove, changes: StockMoveView) => Promise<void>; onDelete: (move: StockMove) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null); const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [all, setAll] = useState(false);
  const moves = data.moves.filter((move) => stockCode(move.code) === code).sort((a, b) => time(b) - time(a));
  if (!moves.length) return null;
  const now = levelOf(code, data.moves, data.sales);
  const work = async (id: string, action: () => Promise<void>) => {
    setBusy(id); setError('');
    try { await action(); setDraft(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el cambio.'); }
    finally { setBusy(''); }
  };
  const remove = (move: StockMove) => {
    const left = levelOf(code, data.moves.filter((other) => other.id !== move.id), data.sales);
    if (confirm(`¿Borrar este movimiento de ${code}?\n\n${KIND[move.kind]} de ${ml(move.ml)}, ${when(move)}\n\n${effect(now, left)}`)) void work(move.id, () => onDelete(move));
  };
  const save = (move: StockMove, changes: StockMoveView) => {
    const issue = validateStockMove({ ...move, ...changes });
    if (issue) { setError(issue); return; }
    void work(move.id, () => onEdit(move, changes));
  };
  return <section aria-label={`Movimientos de ${code}`} className="mt-3 rounded-lg border border-zinc-200 bg-white p-3 text-left">
    <h4 className="text-xs font-semibold text-zinc-900">Lo que se cargó de {code}</h4>
    {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2.5 text-xs text-red-700">{error}</p>}
    <ul className="mt-1 divide-y divide-zinc-100">{moves.slice(0, all ? undefined : SHOWN).map((move) => {
      const editing = draft?.id === move.id ? draft : null;
      const amount = editing && parseMl(editing.amount);
      const changes = editing && amount !== null ? { kind: editing.kind, ml: amount as number, notes: editing.notes.trim() } : null;
      return <li key={move.id} className="py-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0"><p className="text-sm font-semibold tabular-nums text-zinc-900">{KIND[move.kind]}: {ml(move.ml)}</p><p className="mt-0.5 break-words text-xs text-zinc-500">{when(move)}{move.notes && ` · ${move.notes}`}</p></div>
          {!editing && <div className="flex shrink-0 gap-1">
            <button type="button" disabled={!!busy} aria-label={`Editar ${KIND[move.kind].toLowerCase()} de ${ml(move.ml)}`} className="min-h-11 px-2 text-xs font-semibold text-zinc-700 underline" onClick={() => { setError(''); setDraft({ id: move.id, kind: move.kind, amount: move.ml.toLocaleString('es-PY', { useGrouping: false }), notes: move.notes }); }}>Editar</button>
            <button type="button" disabled={!!busy} aria-label={`Borrar ${KIND[move.kind].toLowerCase()} de ${ml(move.ml)}`} className="inline-flex min-h-11 items-center gap-1 px-2 text-xs font-semibold text-red-700 underline" onClick={() => remove(move)}>{busy === move.id && <Loader2 size={13} className="animate-spin" />}Borrar</button>
          </div>}
        </div>
        {editing && <form className="mt-2 grid gap-3 sm:grid-cols-[9rem_8rem_1fr_auto_auto] sm:items-end" aria-label={`Editar movimiento de ${code}`} onSubmit={(event) => { event.preventDefault(); if (changes) save(move, changes); else setError('Escribí los mililitros con números, por ejemplo 310,7 o 1000.'); }}>
          {move.kind === 'conteo' ? <p className="text-xs text-zinc-500 sm:self-center">Conteo</p> : <label className="block text-xs"><span className="mb-1 block text-[11px] text-zinc-500">Movimiento</span><select disabled={!!busy} className={inputClass} value={editing.kind} onChange={(e) => setDraft({ ...editing, kind: e.target.value as StockKind })}><option value="entrada">Entrada</option><option value="salida">Salida</option></select></label>}
          <label className="block text-xs"><span className="mb-1 block text-[11px] text-zinc-500">Mililitros</span><input autoFocus required disabled={!!busy} type="text" inputMode="decimal" autoComplete="off" className={`${inputClass} tabular-nums`} value={editing.amount} onChange={(e) => setDraft({ ...editing, amount: e.target.value })} /></label>
          <label className="block text-xs"><span className="mb-1 block text-[11px] text-zinc-500">Nota (opcional)</span><input maxLength={300} disabled={!!busy} className={inputClass} value={editing.notes} onChange={(e) => setDraft({ ...editing, notes: e.target.value })} /></label>
          <p className="text-xs text-zinc-700 sm:order-last sm:col-span-5">{changes ? <>Se guarda: {ml(changes.ml)}. {effect(now, levelOf(code, data.moves.map((other) => other.id === move.id ? { ...other, ...changes } : other), data.sales))}</> : <span className="text-red-700">No se entiende: probá 310,7</span>}</p>
          <button type="submit" disabled={!!busy || !editing.amount.trim()} className={primaryClass}>{busy && <Loader2 size={14} className="animate-spin" />}Guardar cambio</button>
          <button type="button" disabled={!!busy} className={secondaryClass} onClick={() => { setDraft(null); setError(''); }}>Cancelar</button>
        </form>}
      </li>;
    })}</ul>
    {!all && moves.length > SHOWN && <button type="button" className="min-h-11 text-xs font-semibold text-zinc-700 underline" onClick={() => setAll(true)}>Ver los {moves.length - SHOWN} anteriores</button>}
  </section>;
}
