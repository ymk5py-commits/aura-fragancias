'use client';

import React, { useState } from 'react';
import { CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { PAYMENT_METHODS, daysSince, paraguayDate, saleTotals, type Sale } from '../lib/sales';
import { inputClass, money, primaryClass, secondaryClass } from './ErpForms';

const shortDate = (date: string) => date.split('-').reverse().join('/');
const ago = (days: number) => days <= 0 ? 'hoy' : days === 1 ? 'hace 1 día' : `hace ${days} días`;

/** Formulario en la misma fila: fecha del pago y forma de pago. */
function MarkPaidForm({ sale, onConfirm, onCancel }: { sale: Sale; onConfirm: (paidAt: string, method: string) => Promise<void>; onCancel: () => void }) {
  const today = paraguayDate();
  const [date, setDate] = useState(today < sale.date ? sale.date : today);
  const [method, setMethod] = useState(sale.paymentMethod);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try { await onConfirm(date, method); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo marcar como pagada.'); setBusy(false); }
  };
  return <form onSubmit={submit} className="mt-3 grid gap-3 rounded-lg bg-zinc-50 p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Fecha del pago</span><input className={inputClass} type="date" required min={sale.date} max={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
    <label className="block text-xs"><span className="block text-[11px] text-zinc-500 mb-1">Forma de pago</span><select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
    <button type="submit" disabled={busy || !date} className={primaryClass}>{busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}Confirmar pago</button>
    <button type="button" disabled={busy} className={secondaryClass} onClick={onCancel}>Cancelar</button>
    {error && <p role="alert" className="sm:col-span-4 text-xs text-red-700">{error}</p>}
  </form>;
}

/** Ventas que la clienta se llevó y paga otro día. De todos los meses, la más vieja primero. */
export default function PendingSales({ sales, onEdit, onMarkPaid }: {
  sales: Sale[];
  onEdit: (sale: Sale) => void;
  onMarkPaid: (sale: Sale, paidAt: string, method: string) => Promise<void>;
}) {
  const [paying, setPaying] = useState<string | null>(null);
  if (!sales.length) return null;
  const today = paraguayDate();
  const owed = sales.reduce((sum, sale) => sum + saleTotals(sale).balance, 0);
  return <section aria-labelledby="por-cobrar" className="rounded-xl border border-amber-200 bg-white">
    <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-amber-100 px-4 py-3 sm:px-5">
      <h3 id="por-cobrar" className="flex items-center gap-2 text-sm font-semibold"><Clock size={15} className="text-amber-700" />Por cobrar</h3>
      <p className="text-xs text-zinc-500">{sales.length} {sales.length === 1 ? 'venta' : 'ventas'} · <strong className="text-amber-800 tabular-nums">{money(owed)}</strong> en total</p>
    </header>
    <ul className="divide-y divide-zinc-100">{sales.map((sale) => {
      const totals = saleTotals(sale);
      const days = daysSince(sale.date, today);
      return <li key={sale.id} className="px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => onEdit(sale)} className="min-w-0 text-left" aria-label={`Abrir venta de ${sale.customer}`}>
            <p className="font-semibold text-sm truncate">{sale.customer}{sale.phone && <span className="font-normal text-zinc-500"> · {sale.phone}</span>}</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">Vendida el {shortDate(sale.date)} · <span className={days > 30 ? 'text-red-700 font-medium' : ''}>{ago(days)}</span> · {sale.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}</p>
          </button>
          <div className="flex items-center justify-between gap-4 sm:justify-end">
            <div className="text-right text-[11px] text-zinc-500 tabular-nums"><p>Saldo <strong className="text-sm text-amber-800">{money(totals.balance)}</strong></p><p>Total {money(totals.total)}{sale.collected > 0 ? ` · seña ${money(sale.collected)}` : ''}</p></div>
            {paying !== sale.id && <button type="button" className={secondaryClass} onClick={() => setPaying(sale.id)}><CheckCircle2 size={14} />Marcar pagada</button>}
          </div>
        </div>
        {paying === sale.id && <MarkPaidForm sale={sale} onCancel={() => setPaying(null)} onConfirm={async (paidAt, method) => { await onMarkPaid(sale, paidAt, method); setPaying(null); }} />}
      </li>;
    })}</ul>
  </section>;
}
