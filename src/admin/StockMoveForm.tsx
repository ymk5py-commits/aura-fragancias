import React from 'react';
import { Loader2 } from 'lucide-react';
import { MAX_STOCK_ML, formatAmount, isSupply, parseAmount, stockLabel, type StockKind } from '../lib/stock';
import { inputClass, primaryClass, secondaryClass } from './ErpForms';

export const amountLabel = (code: string) => isSupply(code) ? 'Unidades' : 'Mililitros';
export const badAmount = (code: string) => isSupply(code) ? 'Escribí las unidades con un número entero, por ejemplo 50.' : 'Escribí los mililitros con números, por ejemplo 310,7 o 1000.';
/** Lo que no se pudo leer, en el espacio de un renglón. */
export const unreadable = (code: string) => isSupply(code) ? 'Tiene que ser un número entero, como 50' : 'No se entiende: probá 310,7';

/** Lo que se va a guardar, como lo lee el panel: un punto de más o de menos se ve antes de guardar. */
export function Reading({ code, text }: { code: string; text: string }) {
  const amount = parseAmount(code, text);
  if (amount === null) return <span className="text-red-700">{unreadable(code)}</span>;
  if (amount > MAX_STOCK_ML) return <span className="text-red-700">Máximo: {formatAmount(code, MAX_STOCK_ML)}</span>;
  return <span className="font-semibold text-zinc-700">Se guarda: {formatAmount(code, amount)}</span>;
}

/** Enter pasa al campo siguiente del conteo: guardar es solo con el botón. */
export function nextCountField(event: React.KeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const fields = [...event.currentTarget.form!.querySelectorAll<HTMLInputElement>('input[data-count]')];
  const next = fields[fields.indexOf(event.currentTarget) + 1];
  if (next) next.focus(); else event.currentTarget.blur();
}

export interface MoveDraft { /** El mismo id al reintentar: el servidor no lo carga dos veces. */ id: string; code: string; kind: StockKind; amount: string; notes: string }

/** Entrada o salida de un código, en su mismo renglón. El borrador vive en el panel: la tabla y la lista del celular muestran el mismo. */
export default function StockMoveForm({ draft, busy, error, onChange, onSubmit, onClose }: { draft: MoveDraft; busy: boolean; error: string; onChange: (draft: MoveDraft) => void; onSubmit: () => void; onClose: () => void }) {
  const supply = isSupply(draft.code);
  const example = draft.kind === 'entrada' ? (supply ? 'Ej.: compré 50' : 'Ej.: preparé 1 litro') : (supply ? 'Ej.: rotas, regaladas' : 'Ej.: muestras, pérdida');
  return <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} aria-label={`Movimiento de ${stockLabel(draft.code)}`} className="grid gap-3 rounded-lg bg-zinc-50 p-3 text-left sm:grid-cols-[10rem_8rem_1fr_auto_auto] sm:items-end">
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Movimiento</span><select disabled={busy} className={inputClass} value={draft.kind} onChange={(e) => onChange({ ...draft, kind: e.target.value as StockKind })}><option value="entrada">Entrada</option><option value="salida">Salida</option></select></label>
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">{amountLabel(draft.code)}</span><input autoFocus required disabled={busy} type="text" inputMode={supply ? 'numeric' : 'decimal'} autoComplete="off" className={`${inputClass} tabular-nums`} value={draft.amount} onChange={(e) => onChange({ ...draft, amount: e.target.value })} /></label>
    {draft.amount.trim() && <p className="text-[11px] sm:order-last sm:col-span-5"><Reading code={draft.code} text={draft.amount} /></p>}
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Nota (opcional)</span><input maxLength={300} disabled={busy} className={inputClass} placeholder={example} value={draft.notes} onChange={(e) => onChange({ ...draft, notes: e.target.value })} /></label>
    <button type="submit" disabled={busy || !draft.amount.trim()} className={primaryClass}>{busy && <Loader2 size={14} className="animate-spin" />}Guardar</button>
    <button type="button" disabled={busy} className={secondaryClass} onClick={onClose}>Cancelar</button>
    {error && <p role="alert" className="sm:order-last sm:col-span-5 text-xs text-red-700">{error}</p>}
  </form>;
}
