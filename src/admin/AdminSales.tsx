'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, PackageOpen, Pencil, Plus, Search, Trash2, Wallet, BarChart3, Receipt, FlaskConical, AlertCircle } from 'lucide-react';
import { useProducts } from '../context/ProductsContext';
import { useSettings } from '../context/SettingsContext';
import type { Perfume } from '../types';
import { DEFAULT_BAGS, INITIAL_COSTS, markPaid, paraguayDate, saleTotals, salesCsv, type Sale, type SaleSize } from '../lib/sales';
import { EXPENSE_TYPES, INITIAL_RECIPE, cashBalance, erpSummary, expensesCsv, packagingMissing, recipeSizes, type CashOpening, type CostRecipe, type Expense } from '../lib/erp';
import { saveSale, saveExpense, saveCostRecipe, saveCashOpening, subscribeCashFlow, subscribeCashOpening, subscribePendingSales, subscribeSalePayments, subscribeSales, subscribeExpenses, subscribeSaleConfiguration, importLedger, loadImportSnapshot, saveStockMoves, subscribeStock, deleteSale, deleteExpense, editStockMove, deleteStockMove } from '../lib/salesService';
import { liquidCostPerMl, lowStock, lowSupplies, stockRows, supplyRows, type StockMove, type StockMoveView } from '../lib/stock';
import { CostForm, ExpenseForm, SaleForm, inputClass, money, primaryClass, secondaryClass } from './ErpForms';
import AdminConversions from './AdminConversions';
import AdminImport from './AdminImport';
import LowStockAlert, { LowSupplyAlert } from './LowStockAlert';
import PendingSales from './PendingSales';
import StockPanel from './StockPanel';
import { useStock, type SubscribeStock } from './useStock';
import type { ImportRow } from '../lib/erpImport';

export interface ErpPanelProps {
  sales: Sale[]; expenses: Expense[]; costs: Record<SaleSize, number>; recipe: CostRecipe;
  products: Perfume[]; prices: Record<SaleSize, number>; month: string; setMonth: (month: string) => void;
  loading: boolean; error: string;
  onSaveSale: (sale: Sale) => Promise<void>; onSaveExpense: (expense: Expense) => Promise<void>; onSaveRecipe: (recipe: CostRecipe) => Promise<void>;
  /** Solo administradoras: sin esto no se ofrece borrar. */
  onDeleteSale?: (sale: Sale) => Promise<void>; onDeleteExpense?: (expense: Expense) => Promise<void>;
  onImport?: (rows: ImportRow[], onProgress: (done: number) => void) => Promise<{ created: number; skipped: number }>;
  /** Cuenta de Caja: resumen, ventas y gastos. Sin costos, historial ni conversiones de Meta (eso es de las administradoras). */
  cajaOnly?: boolean;
  /** Saldo de la cuenta cargado una vez; null si todavía no se cargó. */
  cashOpening?: CashOpening | null;
  /** Flujo de caja desde el mes del saldo inicial hasta el mes anterior al elegido; null mientras carga. */
  previousFlow?: number | null;
  onSaveOpening?: (opening: CashOpening | null) => Promise<void>;
  /** Ventas pendientes de pago de cualquier mes. */
  pendingSales?: Sale[];
  /** Ventas pagadas otro día con fecha de pago dentro del mes elegido: ese cobro suma en este mes. */
  payments?: Sale[];
  /** La receta de Costos ya se leyó: alcanza para valorizar el stock, sin esperar las ventas del mes. */
  configurationReady?: boolean;
  /** Stock por código: se lee en Resumen (para avisar qué reponer), al abrir la sección o una venta. */
  onSubscribeStock?: SubscribeStock;
  onSaveStock?: (moves: StockMove[]) => Promise<void>;
  onEditStock?: (move: StockMove, changes: StockMoveView) => Promise<void>; onDeleteStock?: (move: StockMove) => Promise<void>;
}

function OpeningForm({ initial, month, onSave, onClose }: { initial: CashOpening | null; month: string; onSave: (opening: CashOpening | null) => Promise<void>; onClose: () => void }) {
  const [openingMonth, setOpeningMonth] = useState(initial?.month || month);
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const save = async (value: CashOpening | null) => {
    setSaving(true); setError('');
    try { await onSave(value); onClose(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
  };
  const parsed = Number(amount.replace(/[^\d-]/g, ''));
  return <form className="mt-4 space-y-3 border-t border-zinc-100 pt-4" onSubmit={(e) => { e.preventDefault(); void save({ month: openingMonth, amount: parsed }); }}>
    <div className="grid sm:grid-cols-2 gap-3">
      <label className="text-xs"><span className="block text-[10px] text-zinc-500 mb-1">Mes desde el que se arrastra</span><input type="month" required value={openingMonth} min="2020-01" max="2100-12" onChange={(e) => setOpeningMonth(e.target.value)} className={inputClass} /></label>
      <label className="text-xs"><span className="block text-[10px] text-zinc-500 mb-1">Saldo en la cuenta al empezar ese mes (Gs.)</span><input inputMode="numeric" required autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Ej.: 1500000" className={inputClass} /></label>
    </div>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving || !amount.trim() || !Number.isFinite(parsed)} className={primaryClass}>{saving ? 'Guardando…' : 'Guardar saldo'}</button><button type="button" className={secondaryClass} onClick={onClose}>Cancelar</button>{initial && <button type="button" disabled={saving} className={secondaryClass} onClick={() => void save(null)}>Quitar saldo</button>}</div>
  </form>;
}

function download(contents: string, name: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const statusStyle = (status: string) => ['pagada', 'pagado'].includes(status) ? 'bg-emerald-50 text-emerald-700' : status === 'pendiente' ? 'bg-amber-50 text-amber-700' : 'bg-zinc-100 text-zinc-500';
const shortDate = (date: string) => date.split('-').reverse().join('/');
const statusLabel = (status: string) => status === 'pendiente' ? 'pendiente de pago' : status;

export function ErpPanel(props: ErpPanelProps) {
  const { sales, expenses, costs, recipe, products, prices, month, setMonth, loading, error } = props;
  const [view, setView] = useState<'summary' | 'sales' | 'expenses' | 'stock' | 'costs' | 'import'>('summary');
  const [query, setQuery] = useState(''); const [status, setStatus] = useState('todos'); const [type, setType] = useState('todos');
  const [page, setPage] = useState(1); const [saleForm, setSaleForm] = useState<Sale | null>(null); const [expenseForm, setExpenseForm] = useState<Expense | null>(null);
  const [message, setMessage] = useState(''); const [problem, setProblem] = useState(''); const [conversions, setConversions] = useState(false); const [openingForm, setOpeningForm] = useState(false);
  const payments = props.payments; const pendingSales = props.pendingSales ?? [];
  const summary = useMemo(() => erpSummary(sales, expenses, payments ?? []), [sales, expenses, payments]);
  const owed = pendingSales.reduce((sum, sale) => sum + saleTotals(sale).balance, 0);
  const opening = props.cashOpening ?? null;
  const balance = cashBalance(opening, month, props.previousFlow ?? null, summary.cashFlow);
  const openingLabel = opening ? new Date(`${opening.month}-15T12:00:00Z`).toLocaleDateString('es-PY', { month: 'long', year: 'numeric', timeZone: 'America/Asuncion' }) : '';
  const sizes = useMemo(() => recipeSizes(recipe), [recipe]);
  const pendingSizes = useMemo(() => sizes.filter((size) => packagingMissing(recipe, size)), [recipe, sizes]);
  const salePrices = useMemo(() => Object.fromEntries(sizes.map((size) => [size, prices[size] ?? 0])), [sizes, prices]);
  const saleFormStock = useStock(saleForm ? props.onSubscribeStock : undefined);
  const [stockFilter, setStockFilter] = useState<'reponer' | 'envases' | undefined>();
  const summaryStock = useStock(view === 'summary' ? props.onSubscribeStock : undefined);
  const low = useMemo(() => summaryStock.data ? lowStock({ rows: stockRows({ products, ...summaryStock.data, costPerMl: 0 }), products, sales: summaryStock.data.sales, today: paraguayDate() }) : [], [products, summaryStock.data]);
  const lowSupply = useMemo(() => summaryStock.data ? lowSupplies(supplyRows({ packaging: recipe.packaging, bagCost: recipe.bagCost, ...summaryStock.data })) : [], [recipe, summaryStock.data]);
  const text = query.toLocaleLowerCase().trim();
  const filteredSales = sales.filter((s) => status === 'todos' || s.status === status).filter((s) => !text || [s.customer, s.phone, s.id, s.sourceOrderCode, ...s.items.flatMap((i) => [i.code, i.name])].some((v) => v?.toLocaleLowerCase().includes(text)));
  const filteredExpenses = expenses.filter((e) => type === 'todos' || e.type === type).filter((e) => !text || [e.category, e.description, e.payee].some((v) => v.toLocaleLowerCase().includes(text)));
  const rows = view === 'expenses' ? filteredExpenses.length : filteredSales.length; const pages = Math.max(1, Math.ceil(rows / 25));
  useEffect(() => setPage(1), [month, query, status, type, view]);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  const selectedMonth = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('es-PY', { month: 'long', year: 'numeric', timeZone: 'America/Asuncion' });
  const newSale = () => setSaleForm({ id: `VENTA-${crypto.randomUUID()}`, date: paraguayDate(), customer: '', phone: '', channel: 'WhatsApp', paymentMethod: 'Transferencia', status: 'pagada', discount: 0, deliveryCharged: 0, deliveryActual: 0, otherCosts: 0, bags: DEFAULT_BAGS, bagCost: recipe.bagCost, collected: 0, notes: '', items: [{ code: '', name: '', size: '30 ML', quantity: 1, unitPrice: prices['30 ML'], unitCost: costs['30 ML'] }] });
  const newExpense = () => setExpenseForm({ id: `GASTO-${crypto.randomUUID()}`, date: paraguayDate(), type: 'Operativo', category: '', description: '', payee: '', amount: 0, paymentMethod: 'Transferencia', status: 'pagado', notes: '' });
  const saveWithNotice = async (kind: 'sale' | 'expense', data: Sale | Expense) => {
    if (kind === 'sale') await props.onSaveSale(data as Sale); else await props.onSaveExpense(data as Expense);
    const paidAt = kind === 'sale' ? (data as Sale).paidAt : null;
    const where = data.date.slice(0, 7) === month ? 'El resumen se actualiza automáticamente.'
      : paidAt?.slice(0, 7) === month ? `La venta es de ${data.date.slice(0, 7)}; el cobro suma en la caja de este mes.`
      : `Registrado en ${data.date.slice(0, 7)}; cambiá el período para verlo.`;
    setMessage(`${kind === 'sale' ? 'Venta guardada' : 'Gasto guardado'}. ${where}`);
  };
  /** Pregunta con los datos a la vista y borra. Devuelve false si se arrepintió. */
  const removeSale = async (sale: Sale) => {
    const effect = sale.status === 'anulada' ? 'Sale del registro de ventas.' : 'Sale de la caja y del resumen, y lo que descontó vuelve al stock.';
    if (!confirm(`¿Borrar esta venta?\n\n${sale.customer || 'Sin nombre'} · ${money(saleTotals(sale).total)} · ${shortDate(sale.date)}\n\n${effect} No se puede deshacer desde el panel.`)) return false;
    await props.onDeleteSale!(sale); setProblem(''); setMessage(`Venta de ${sale.customer || 'sin nombre'} borrada.`);
    return true;
  };
  const removeExpense = async (expense: Expense) => {
    if (!confirm(`¿Borrar este gasto?\n\n${expense.description} · ${money(expense.amount)} · ${shortDate(expense.date)}\n\nSale de la caja y del resumen. No se puede deshacer desde el panel.`)) return false;
    await props.onDeleteExpense!(expense); setProblem(''); setMessage(`Gasto «${expense.description}» borrado.`);
    return true;
  };
  const removeFromList = (remove: Promise<boolean>) => { void remove.catch((e) => { setMessage(''); setProblem(e instanceof Error ? e.message : 'No se pudo borrar.'); }); };
  const markPaidWithNotice = async (sale: Sale, paidAt: string, method: string) => {
    await props.onSaveSale(markPaid(sale, paidAt, method));
    setMessage(`Venta de ${sale.customer} marcada como pagada. ${paidAt.slice(0, 7) === month ? 'El cobro suma en la caja de este mes.' : `El cobro cuenta en la caja de ${paidAt.slice(0, 7)}.`}`);
  };
  const ranking = useMemo(() => {
    const map = new Map<string, { name: string; units: number }>();
    for (const sale of sales.filter((s) => s.status !== 'anulada')) for (const item of sale.items) {
      const previous = map.get(item.code) || { name: item.name, units: 0 };
      map.set(item.code, { name: item.name, units: previous.units + item.quantity });
    }
    return [...map.entries()].sort((a, b) => b[1].units - a[1].units).slice(0, 5);
  }, [sales]);
  // Resultado como cuenta: lo que suma en verde con «+», lo que resta en rojo con «−» y los subtotales en negrita.
  // El signo va siempre en texto, además del color. Un renglón que suma pero viene negativo (delivery a pérdida) se muestra como resta.
  type Line = [label: string, value: number | null, kind: 'add' | 'sub' | 'subtotal' | 'total'];
  const breakdown = (title: string, values: Line[], note?: string) => <section className="bg-white rounded-xl border border-zinc-200 p-5"><h3 className="font-semibold text-sm">{title}</h3><div className="mt-4 divide-y divide-zinc-100 text-xs">{values.map(([label, value, kind]) => {
    const effect = value == null ? null : kind === 'sub' ? -value : value;
    const result = kind === 'subtotal' || kind === 'total';
    const sign = effect == null || effect === 0 ? '' : effect > 0 ? (result ? '' : '+ ') : '− ';
    const tone = effect == null ? 'text-zinc-500' : result ? (effect < 0 ? 'text-red-700' : 'text-zinc-900') : effect < 0 ? 'text-red-700' : effect > 0 ? 'text-emerald-700' : 'text-zinc-500';
    return <div key={label} className={`flex justify-between gap-3 py-3 ${result ? 'border-t-zinc-300' : ''} ${kind === 'total' ? 'text-sm' : ''}`}><span className={result ? 'font-semibold text-zinc-900' : 'text-zinc-500'}>{label}</span><strong className={`tabular-nums whitespace-nowrap ${tone} ${result ? 'font-bold' : 'font-semibold'}`}>{effect == null ? money(null) : `${sign}${money(Math.abs(effect))}`}</strong></div>;
  })}</div><p className="mt-3 flex gap-4 text-[11px] text-zinc-500"><span><span className="font-semibold text-emerald-700">+</span> suma</span><span><span className="font-semibold text-red-700">−</span> resta</span><span><span className="font-semibold text-zinc-900">Negrita</span>: resultado</span></p>{note && <p className="text-[11px] text-zinc-400 mt-3 leading-relaxed">{note}</p>}</section>;
  return <div className="space-y-6">
    <div className="flex flex-col md:flex-row justify-between gap-4 md:items-center">
      <div><span className="text-[10px] uppercase tracking-[0.22em] font-semibold text-aura-gold-deep">Administración del negocio</span><h2 className="text-3xl font-luxury font-semibold mt-1">Caja Äura</h2><p className="text-xs text-zinc-500 mt-1">Ventas, gastos y resultados en un solo lugar.</p></div>
      <div className="flex flex-wrap items-end gap-2"><label><span className="block text-[10px] text-zinc-500 mb-1">Período</span><input aria-label="Período de caja" type="month" value={month} min="2020-01" max="2100-12" onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} className={`${inputClass} min-w-[13rem] sm:min-w-0 sm:max-w-44`} /></label><button onClick={newExpense} disabled={loading || !!error} className={secondaryClass}><Plus size={15} /> Gasto</button><button onClick={newSale} disabled={loading || !!error} className={primaryClass}><Plus size={15} /> Nueva venta</button></div>
    </div>
    <nav className="inline-flex max-w-full overflow-x-auto gap-1 rounded-xl bg-zinc-100 p-1" aria-label="Secciones de caja">{([{ id: 'summary', label: 'Resumen', icon: BarChart3 }, { id: 'sales', label: 'Ventas', icon: Wallet }, { id: 'expenses', label: 'Gastos', icon: Receipt }, ...(props.onSubscribeStock ? [{ id: 'stock' as const, label: 'Stock', icon: PackageOpen }] : []), ...(props.cajaOnly ? [] : [{ id: 'costs' as const, label: 'Costos', icon: FlaskConical }]), ...(props.onImport && !props.cajaOnly ? [{ id: 'import' as const, label: 'Historial', icon: Download }] : [])] as const).map((item) => <button key={item.id} onClick={() => { setView(item.id); setQuery(''); setProblem(''); setStockFilter(undefined); }} aria-current={view === item.id ? 'page' : undefined} className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 sm:px-4 py-2.5 text-xs font-semibold ${view === item.id ? 'bg-white text-aura-ink shadow-sm' : 'text-zinc-500 hover:text-zinc-800'}`}><item.icon size={15} className="hidden sm:block" />{item.label}</button>)}</nav>
    {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex justify-between gap-3">{message}<button onClick={() => setMessage('')} aria-label="Cerrar aviso">×</button></div>}
    {problem && <div role="alert" className="flex justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{problem}<button onClick={() => setProblem('')} aria-label="Cerrar aviso">×</button></div>}
    {error && <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800 flex gap-2"><AlertCircle size={18} className="shrink-0" />No se pudo cargar la caja. {error}</div>}
    {/* El stock no depende del mes: el aviso queda a la vista mientras carga otro período. */}
    {view === 'summary' && <LowStockAlert low={low} list action="Ver en Stock" onAction={() => { setStockFilter('reponer'); setView('stock'); }} />}
    {view === 'summary' && <LowSupplyAlert low={lowSupply} action="Ver en Stock" onAction={() => { setStockFilter('envases'); setView('stock'); }} />}
    {view === 'summary' && summaryStock.error && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">No se pudo revisar qué hay que reponer. {summaryStock.error}</p>}
    {loading && !error && !(view === 'stock' && props.configurationReady) && <div className="flex items-center gap-2 text-sm text-zinc-500 py-12 justify-center"><Loader2 size={18} className="animate-spin" />Cargando caja…</div>}
    {!loading && !error && view === 'summary' && <>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">{[
        { label: 'Ventas de productos', value: summary.revenue, hint: `${summary.count} ventas · ${summary.units} unidades` },
        { label: 'Cobrado', value: summary.collected, hint: `Por cobrar: ${money(summary.receivable)}` },
        { label: 'Gastos operativos', value: summary.operating, hint: 'Publicidad, servicios y funcionamiento' },
        { label: 'Ganancia neta', value: summary.netProfit, hint: 'Margen de ventas − gastos operativos', accent: true },
      ].map((card) => <section key={card.label} className={`rounded-xl border border-zinc-200 p-5 ${card.accent ? 'bg-aura-ink text-white border-aura-ink' : 'bg-white border-zinc-200'}`}><p className={`text-[10px] uppercase tracking-wider font-semibold ${card.accent ? 'text-white/50' : 'text-zinc-400'}`}>{card.label}</p><p className={`text-xl sm:text-2xl font-luxury font-semibold mt-3 tabular-nums ${card.accent ? 'text-aura-gold' : 'text-zinc-900'}`}>{money(card.value)}</p><p className={`text-[10px] mt-2 ${card.accent ? 'text-white/50' : 'text-zinc-500'}`}>{card.hint}</p></section>)}</div>
      {pendingSales.length > 0 && <p className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-2"><span>Por cobrar: {pendingSales.length} {pendingSales.length === 1 ? 'venta' : 'ventas'} pendientes de pago, <strong className="tabular-nums">{money(owed)}</strong> en total (de todos los meses).</span><button type="button" className="font-semibold underline min-h-11 sm:min-h-0" onClick={() => setView('sales')}>Ver ventas por cobrar</button></p>}
      {summary.missingCosts > 0 && <p className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">Hay {summary.missingCosts} ventas sin costo completo. Completalas para calcular la ganancia del período.</p>}
      <div className="grid lg:grid-cols-2 gap-5">
        {breakdown(`Resultado de ${selectedMonth}`, [['Ventas de productos (con descuentos)', summary.revenue, 'add'], ['Costo de mercadería vendida', summary.productCost, 'sub'], ['Margen delivery (cobrado − real)', summary.deliveryMargin, 'add'], ...(summary.otherCosts ? [['Comisiones / otros costos', summary.otherCosts, 'sub'] as Line] : []), ['Margen de ventas', summary.grossProfit, 'subtotal'], ['Gastos operativos', summary.operating, 'sub'], ['Ganancia neta del período', summary.netProfit, 'total']])}
        <section className="bg-white rounded-xl border border-zinc-200 p-5"><h3 className="font-semibold text-sm">Movimientos y flujo de caja</h3><div className="mt-4 divide-y divide-zinc-100 text-xs">
          {balance && <div className="flex justify-between gap-3 py-3"><span className="text-zinc-500">Saldo inicial de caja <span className="text-zinc-400">(viene del mes anterior)</span></span><strong className="tabular-nums whitespace-nowrap">{money(balance.start)}</strong></div>}
          {([['Compras de mercadería / insumos', summary.merchandise], ['Inversiones / equipamiento', summary.investment], ['Retiros de socios', summary.withdrawals], ['Gastos pendientes de pago', summary.payable], ['Flujo de caja del mes', summary.cashFlow]] as const).map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-3"><span className="text-zinc-500">{label}</span><strong className={`tabular-nums whitespace-nowrap ${value < 0 ? 'text-red-600' : ''}`}>{money(value)}</strong></div>)}
          {balance && <div className="flex justify-between gap-3 py-3 font-semibold"><span>Saldo final de caja <span className="font-normal text-zinc-400">(pasa al mes siguiente)</span></span><strong className={`tabular-nums whitespace-nowrap ${balance.end < 0 ? 'text-red-600' : ''}`}>{money(balance.end)}</strong></div>}
        </div>
        {opening && !balance && props.previousFlow !== null && <p className="text-[11px] text-zinc-500 mt-3">El saldo se arrastra desde {openingLabel}. Este mes es anterior.</p>}
        {opening && props.previousFlow === null && <p className="text-[11px] text-zinc-500 mt-3">Calculando saldo…</p>}
        <p className="text-[11px] text-zinc-400 mt-3 leading-relaxed">Flujo = cobros − delivery real − comisiones − gastos pagados (incluye compras, inversiones y retiros). Lo que se paga otro día cuenta en el mes del pago. {opening ? `Saldo final = saldo inicial + flujo del mes. El saldo arranca en ${openingLabel} con ${money(opening.amount)}.` : 'Cargá una vez el saldo de la cuenta para que el saldo final de cada mes pase al siguiente.'} La ganancia neta es del mes y no se arrastra.</p>
        {props.onSaveOpening && !openingForm && <button type="button" className={`${secondaryClass} mt-3`} onClick={() => setOpeningForm(true)}>{opening ? 'Cambiar saldo inicial' : 'Cargar saldo inicial'}</button>}
        {props.onSaveOpening && openingForm && <OpeningForm initial={opening} month={month} onSave={props.onSaveOpening} onClose={() => setOpeningForm(false)} />}
        </section>
      </div>
      <div className="grid lg:grid-cols-2 gap-5"><section className="bg-white rounded-xl border border-zinc-200 p-5"><h3 className="font-semibold text-sm mb-4">Fragancias más vendidas</h3>{ranking.length ? <div className="space-y-4">{ranking.map(([code, item], index) => <div key={code} className="flex gap-3 items-center"><span className="w-7 h-7 rounded-full bg-aura-ivory text-aura-gold-deep text-xs flex justify-center items-center">{index + 1}</span><div className="flex-1 min-w-0"><p className="text-xs font-medium truncate">{item.name}</p><p className="text-[10px] text-zinc-400">{code}</p></div><span className="text-xs font-semibold">{item.units} un.</span></div>)}</div> : <p className="text-xs text-zinc-400 py-5">Las fragancias aparecerán al registrar ventas.</p>}</section><section className="bg-white rounded-xl border border-zinc-200 p-5"><h3 className="font-semibold text-sm mb-3">Empezá a gestionar desde acá</h3><p className="text-xs text-zinc-500 leading-relaxed">Registrá ventas de WhatsApp, mostrador o mayoristas con sus precios reales. Los nuevos pedidos web entran automáticamente en caja cuando los confirmás en Pedidos. Revisá después el delivery y las comisiones.</p><div className="flex flex-wrap gap-2 mt-4"><button className={primaryClass} onClick={newSale}><Plus size={15} /> Registrar venta</button><button className={secondaryClass} onClick={newExpense}><Plus size={15} /> Registrar gasto</button></div><p className="text-[11px] text-zinc-400 mt-4">La caja muestra los registros guardados en el ERP. Podés revisar e incorporar la copia de Google Sheets en Historial.</p></section></div>
      {!props.cajaOnly && <><button className="text-xs text-zinc-500 underline" onClick={() => setConversions(!conversions)}>{conversions ? 'Cerrar conversiones de Meta' : 'Herramienta de conversiones de Meta'}</button>{conversions && <div className="bg-white border border-zinc-200 rounded-xl p-5"><p className="text-xs text-amber-800 mb-4">Solo envía conversiones a Meta, sin crear registros de caja. Evitá repetir conversiones de pedidos web ya confirmados.</p><AdminConversions /></div>}</>}
    </>}
    {!loading && !error && (view === 'sales' || view === 'expenses') && <>
      {view === 'sales' && <PendingSales sales={pendingSales} onEdit={setSaleForm} onMarkPaid={markPaidWithNotice} />}
      <div className="flex flex-col sm:flex-row gap-3 justify-between sm:items-center"><div><h3 className="font-luxury text-xl font-semibold">{view === 'sales' ? 'Registro de ventas' : 'Registro de gastos'}</h3><p className="text-xs text-zinc-400 mt-1">{rows} registros · {selectedMonth}</p></div><div className="flex flex-wrap gap-2"><div className="relative flex-1 min-w-40"><Search size={15} className="absolute top-3 left-3 text-zinc-400" /><input aria-label="Buscar en caja" className={`${inputClass} pl-9`} placeholder={view === 'sales' ? 'Cliente, fragancia, código…' : 'Categoría, proveedor, detalle…'} value={query} onChange={(e) => setQuery(e.target.value)} /></div>{view === 'sales' ? <select aria-label="Estado de ventas" className={`${inputClass} w-auto`} value={status} onChange={(e) => setStatus(e.target.value)}><option value="todos">Todos los estados</option><option value="pagada">Pagadas</option><option value="pendiente">Pendientes de pago</option><option value="anulada">Anuladas</option></select> : <select aria-label="Tipo de gastos" className={`${inputClass} w-auto`} value={type} onChange={(e) => setType(e.target.value)}><option value="todos">Todos los tipos</option>{EXPENSE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>}<button disabled={!rows} className={secondaryClass} onClick={() => download(view === 'sales' ? salesCsv(filteredSales) : expensesCsv(filteredExpenses), `aura-${view === 'sales' ? 'ventas' : 'gastos'}-${month}.csv`)}><Download size={15} /> Exportar</button></div></div>
      <div className="bg-white rounded-xl border border-zinc-200 overflow-x-auto">
        {view === 'sales' ? <table className="hidden sm:table w-full text-left min-w-[850px] text-xs"><thead className="bg-zinc-50 text-zinc-400 text-[10px] uppercase tracking-wider"><tr>{['Fecha / canal', 'Cliente / fragancias', 'Productos', 'Delivery', 'Costo total', 'Margen', 'Cobro / estado', ''].map((h, i) => <th key={i} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead><tbody>{filteredSales.slice((page - 1) * 25, page * 25).map((sale) => {
          const totals = saleTotals(sale);
          return <tr key={sale.id} className={`border-t hover:bg-zinc-50 ${sale.status === 'anulada' ? 'opacity-50' : ''}`}><td className="p-4 whitespace-nowrap"><span className="font-medium">{shortDate(sale.date)}</span><p className="text-[10px] text-zinc-400 mt-1">{sale.channel}</p>{sale.sourceOrderCode && <p className="text-[10px] text-blue-600 mt-1">{sale.sourceOrderCode}</p>}</td><td className="p-4"><p className="font-semibold">{sale.customer || 'Sin nombre'}</p><div className="mt-1 space-y-1">{sale.items.map((item, i) => <p key={i} className="text-[10px] text-zinc-500">{item.quantity} × {item.name} · {item.size}<span className="text-zinc-400"> · {item.code}</span></p>)}</div></td><td className="p-4 whitespace-nowrap tabular-nums">{money(totals.revenue)}</td><td className="p-4 whitespace-nowrap"><p className="tabular-nums">{money(sale.deliveryCharged)}</p><p className="text-[10px] text-zinc-400 mt-1">Real: {money(sale.deliveryActual)}</p></td><td className="p-4 whitespace-nowrap tabular-nums">{totals.costsComplete ? money(totals.productCost) : 'Por completar'}{sale.items.length === 1 && <p className="text-[10px] text-zinc-400 mt-1 font-normal">Unitario: {money(sale.items[0].unitCost)}</p>}</td><td className={`p-4 whitespace-nowrap font-semibold tabular-nums ${(totals.profit ?? 0) < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{money(totals.profit)}</td><td className="p-4 whitespace-nowrap"><span className={`px-2 py-1 rounded-full text-[10px] ${statusStyle(sale.status)}`}>{statusLabel(sale.status)}</span><p className="text-[10px] text-zinc-500 mt-2">{money(sale.collected)} · {sale.paymentMethod}</p>{sale.paidAt && <p className="text-[10px] text-emerald-700 mt-1">Pagó el {shortDate(sale.paidAt)}</p>}{totals.balance > 0 && <p className="text-[10px] text-amber-700 mt-1">Saldo: {money(totals.balance)}</p>}</td><td className="whitespace-nowrap p-4"><button aria-label={`Editar venta de ${sale.customer || sale.items[0]?.name}`} className="p-2 rounded-lg hover:bg-zinc-100" onClick={() => setSaleForm(sale)}><Pencil size={15} /></button>{props.onDeleteSale && <button aria-label={`Borrar venta de ${sale.customer || sale.items[0]?.name}`} className="ml-1 rounded-lg p-2 text-red-700 hover:bg-red-50" onClick={() => removeFromList(removeSale(sale))}><Trash2 size={15} /></button>}</td></tr>;
        })}</tbody></table> : <table className="hidden sm:table w-full text-left min-w-[650px] text-xs"><thead className="bg-zinc-50 text-zinc-400 text-[10px] uppercase tracking-wider"><tr>{['Fecha', 'Tipo / categoría', 'Detalle / proveedor', 'Monto', 'Estado', ''].map((h, i) => <th key={i} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead><tbody>{filteredExpenses.slice((page - 1) * 25, page * 25).map((expense) => <tr key={expense.id} className={`border-t hover:bg-zinc-50 ${expense.status === 'anulado' ? 'opacity-50' : ''}`}><td className="p-4 whitespace-nowrap">{shortDate(expense.date)}</td><td className="p-4"><p className="font-medium">{expense.type}</p><p className="text-[10px] text-zinc-400 mt-1">{expense.category}</p></td><td className="p-4"><p>{expense.description}</p><p className="text-[10px] text-zinc-400 mt-1">{expense.payee || '—'} · {expense.paymentMethod}</p></td><td className="p-4 font-semibold whitespace-nowrap tabular-nums">{money(expense.amount)}</td><td className="p-4"><span className={`rounded-full px-2 py-1 text-[10px] ${statusStyle(expense.status)}`}>{expense.status}</span></td><td className="whitespace-nowrap p-4"><button aria-label={`Editar gasto ${expense.description}`} className="p-2 hover:bg-zinc-100 rounded-lg" onClick={() => setExpenseForm(expense)}><Pencil size={15} /></button>{props.onDeleteExpense && <button aria-label={`Borrar gasto ${expense.description}`} className="ml-1 rounded-lg p-2 text-red-700 hover:bg-red-50" onClick={() => removeFromList(removeExpense(expense))}><Trash2 size={15} /></button>}</td></tr>)}</tbody></table>}
        {/* En el celular, una tarjeta por movimiento en vez de una tabla de 8 columnas que obliga a deslizar de costado. */}
        {view === 'sales' ? <ul className="sm:hidden divide-y divide-zinc-100">{filteredSales.slice((page - 1) * 25, page * 25).map((sale) => {
          const totals = saleTotals(sale);
          return <li key={sale.id} className={sale.status === 'anulada' ? 'opacity-50' : ''}><button type="button" onClick={() => setSaleForm(sale)} aria-label={`Editar venta de ${sale.customer || sale.items[0]?.name}`} className="w-full text-left px-4 pt-3.5 active:bg-zinc-50">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold text-sm truncate">{sale.customer || 'Sin nombre'}</p><p className="text-[11px] text-zinc-500 mt-0.5">{shortDate(sale.date)} · {sale.channel}{sale.sourceOrderCode ? ` · ${sale.sourceOrderCode}` : ''}</p></div><p className="text-sm font-semibold tabular-nums whitespace-nowrap">{money(totals.total)}</p></div>
            <div className="mt-1.5 space-y-0.5">{sale.items.map((item, i) => <p key={i} className="text-[11px] text-zinc-500 truncate">{item.quantity} × {item.name} · {item.size}</p>)}</div>
            <div className="mt-2 flex items-center justify-between gap-3 text-[11px]"><span className={`px-2 py-0.5 rounded-full ${statusStyle(sale.status)}`}>{statusLabel(sale.status)}{totals.balance > 0 ? ` · saldo ${money(totals.balance)}` : ''}{sale.paidAt ? ` · pagó el ${shortDate(sale.paidAt)}` : ''}</span><span className={`tabular-nums ${(totals.profit ?? 0) < 0 ? 'text-red-600' : 'text-emerald-700'}`}>Margen {money(totals.profit)}</span></div>
          </button>
          <div className="flex justify-end gap-2 px-4 pb-2"><button type="button" className="min-h-11 px-2 text-xs font-semibold text-zinc-700 underline" onClick={() => setSaleForm(sale)}>Editar</button>{props.onDeleteSale && <button type="button" aria-label={`Borrar venta de ${sale.customer || sale.items[0]?.name}`} className="min-h-11 px-2 text-xs font-semibold text-red-700 underline" onClick={() => removeFromList(removeSale(sale))}>Borrar</button>}</div></li>;
        })}</ul> : <ul className="sm:hidden divide-y divide-zinc-100">{filteredExpenses.slice((page - 1) * 25, page * 25).map((expense) => <li key={expense.id} className={expense.status === 'anulado' ? 'opacity-50' : ''}><button type="button" onClick={() => setExpenseForm(expense)} aria-label={`Editar gasto ${expense.description}`} className="w-full text-left px-4 pt-3.5 active:bg-zinc-50">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold text-sm truncate">{expense.description}</p><p className="text-[11px] text-zinc-500 mt-0.5">{shortDate(expense.date)} · {expense.type} · {expense.category}</p></div><p className="text-sm font-semibold tabular-nums whitespace-nowrap">{money(expense.amount)}</p></div>
          <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-zinc-500"><span className={`px-2 py-0.5 rounded-full ${statusStyle(expense.status)}`}>{expense.status}</span><span className="truncate">{expense.payee || '—'} · {expense.paymentMethod}</span></div>
        </button>
          <div className="flex justify-end gap-2 px-4 pb-2"><button type="button" className="min-h-11 px-2 text-xs font-semibold text-zinc-700 underline" onClick={() => setExpenseForm(expense)}>Editar</button>{props.onDeleteExpense && <button type="button" aria-label={`Borrar gasto ${expense.description}`} className="min-h-11 px-2 text-xs font-semibold text-red-700 underline" onClick={() => removeFromList(removeExpense(expense))}>Borrar</button>}</div></li>)}</ul>}
        {rows === 0 && <div className="text-center py-16 px-5"><Wallet size={28} className="text-zinc-300 mx-auto mb-3" /><p className="font-medium text-sm">{query ? 'No hay coincidencias' : `Todavía no hay ${view === 'sales' ? 'ventas' : 'gastos'} en este período`}</p><p className="text-xs text-zinc-400 mt-2">{query ? 'Probá con otro nombre o código.' : 'Registrá el primer movimiento o elegí otro mes.'}</p></div>}
      </div>
      {rows > 25 && <div className="flex justify-between items-center text-xs text-zinc-500"><span>Página {page} de {pages} · Exportar incluye todos los resultados</span><div className="flex gap-2"><button className={secondaryClass} disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button><button className={secondaryClass} disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente</button></div></div>}
    </>}
    {/* El stock no depende del mes: no se desarma mientras carga otro período ni si falla otra parte de la caja. */}
    {props.configurationReady && view === 'stock' && props.onSubscribeStock && props.onSaveStock && props.onEditStock && props.onDeleteStock && <StockPanel initialFilter={stockFilter === 'reponer' ? 'reponer' : undefined} showSupplies={stockFilter === 'envases'} products={products} costPerMl={liquidCostPerMl(recipe)} packaging={recipe.packaging} bagCost={recipe.bagCost} prices={salePrices} readOnly={props.cajaOnly} subscribe={props.onSubscribeStock} onSave={props.onSaveStock} onEditMove={props.onEditStock} onDeleteMove={props.onDeleteStock} />}
    {!loading && !error && view === 'costs' && !props.cajaOnly && <CostForm initial={recipe} onSave={props.onSaveRecipe} />}
    {!loading && !error && view === 'import' && props.onImport && !props.cajaOnly && <AdminImport products={products.map(p => ({ id: p.code, name: p.name }))} sizes={sizes} month={month} onImport={props.onImport} onLoadSnapshot={loadImportSnapshot} />}
    {saleForm && <SaleForm initial={saleForm} products={products} costs={costs} prices={prices} stock={saleFormStock.data} stockError={!!saleFormStock.error} pendingSizes={pendingSizes} onClose={() => setSaleForm(null)} onSave={(sale) => saveWithNotice('sale', sale)} onDelete={props.onDeleteSale && removeSale} />}
    {expenseForm && <ExpenseForm initial={expenseForm} onClose={() => setExpenseForm(null)} onSave={(expense) => saveWithNotice('expense', expense)} onDelete={props.onDeleteExpense && removeExpense} />}
  </div>;
}

export default function AdminSales({ cajaOnly = false }: { cajaOnly?: boolean }) {
  const { products } = useProducts(); const { settings } = useSettings();
  const [month, setMonth] = useState(paraguayDate().slice(0, 7)); const [sales, setSales] = useState<Sale[]>([]); const [expenses, setExpenses] = useState<Expense[]>([]);
  const [costs, setCosts] = useState(INITIAL_COSTS); const [recipe, setRecipe] = useState(INITIAL_RECIPE);
  const [loaded, setLoaded] = useState({ month: '', sales: false, expenses: false, payments: false, configuration: false });
  const [periodError, setPeriodError] = useState(''); const [configurationError, setConfigurationError] = useState('');
  const [cashOpening, setCashOpening] = useState<CashOpening | null>(null); const [openingLoaded, setOpeningLoaded] = useState(false);
  const [previousFlow, setPreviousFlow] = useState<{ key: string; flow: number } | null>(null);
  const [pendingSales, setPendingSales] = useState<Sale[]>([]); const [payments, setPayments] = useState<Sale[]>([]);
  // Las ventas por cobrar no dependen del mes: una sola suscripción.
  useEffect(() => {
    let cancelled = false; let unsubscribe: (() => void) | undefined;
    const fail = (e: Error) => { if (!cancelled) setPeriodError(e.message); };
    void subscribePendingSales((data) => { if (!cancelled) setPendingSales(data); }, fail)
      .then((stop) => { if (cancelled) stop(); else unsubscribe = stop; }).catch((e) => fail(e instanceof Error ? e : new Error(String(e))));
    return () => { cancelled = true; unsubscribe?.(); };
  }, []);
  useEffect(() => {
    let cancelled = false; let unsubscribe: (() => void) | undefined;
    const fail = (e: Error) => { if (!cancelled) setConfigurationError(e.message); };
    void subscribeCashOpening((value) => { if (!cancelled) { setCashOpening(value); setOpeningLoaded(true); } }, fail)
      .then((stop) => { if (cancelled) stop(); else unsubscribe = stop; }).catch((e) => fail(e instanceof Error ? e : new Error(String(e))));
    return () => { cancelled = true; unsubscribe?.(); };
  }, []);
  // Flujo de los meses entre el saldo inicial y el mes anterior al elegido: da el saldo con que arranca el mes.
  const flowKey = cashOpening && month > cashOpening.month ? `${cashOpening.month}|${month}` : '';
  useEffect(() => {
    if (!flowKey) return;
    let cancelled = false; let unsubscribe: (() => void) | undefined;
    const [startMonth, current] = flowKey.split('|');
    const [year, m] = current.split('-').map(Number);
    const to = new Date(Date.UTC(year, m - 1, 0)).toISOString().slice(0, 10);
    const fail = (e: Error) => { if (!cancelled) setPeriodError(e.message); };
    void subscribeCashFlow(`${startMonth}-01`, to, (flow) => { if (!cancelled) setPreviousFlow({ key: flowKey, flow }); }, fail)
      .then((stop) => { if (cancelled) stop(); else unsubscribe = stop; }).catch((e) => fail(e instanceof Error ? e : new Error(String(e))));
    return () => { cancelled = true; unsubscribe?.(); };
  }, [flowKey]);
  const previous = !cashOpening ? null : !flowKey ? 0 : previousFlow?.key === flowKey ? previousFlow.flow : null;
  // La receta no depende del mes. No volver a leerla al cambiar el período.
  useEffect(() => {
    let cancelled = false; let unsubscribe: (() => void) | undefined;
    const fail = (e: Error) => { if (!cancelled) setConfigurationError(e.message); };
    void subscribeSaleConfiguration((data) => {
      if (cancelled) return;
      setCosts(data.costs); setRecipe(data.recipe); setConfigurationError('');
      setLoaded((l) => ({ ...l, configuration: true }));
    }, fail).then((stop) => { if (cancelled) stop(); else unsubscribe = stop; }).catch((e) => fail(e instanceof Error ? e : new Error(String(e))));
    return () => { cancelled = true; unsubscribe?.(); };
  }, []);
  useEffect(() => {
    let cancelled = false; const subscriptions: (() => void)[] = [];
    const fail = (e: Error) => { if (!cancelled) setPeriodError(e.message); };
    const ready = (key: 'sales' | 'expenses' | 'payments') => { if (!cancelled) setLoaded((l) => ({ ...l, [key]: true })); };
    setPeriodError(''); setLoaded((l) => ({ ...l, month, sales: false, expenses: false, payments: false })); setSales([]); setExpenses([]); setPayments([]);
    const [year, m] = month.split('-').map(Number); const from = `${month}-01`; const to = `${month}-${new Date(Date.UTC(year, m, 0)).getUTCDate()}`;
    const attach = async (promise: Promise<() => void>) => { try { const unsubscribe = await promise; if (cancelled) unsubscribe(); else subscriptions.push(unsubscribe); } catch (e) { fail(e instanceof Error ? e : new Error(String(e))); } };
    void attach(subscribeSales(from, to, (data) => { if (!cancelled) { setSales(data); ready('sales'); } }, fail));
    void attach(subscribeExpenses(from, to, (data) => { if (!cancelled) { setExpenses(data); ready('expenses'); } }, fail));
    void attach(subscribeSalePayments(from, to, (data) => { if (!cancelled) { setPayments(data); ready('payments'); } }, fail));
    return () => { cancelled = true; subscriptions.forEach((unsubscribe) => unsubscribe()); };
  }, [month]);
  // Se saca de la pantalla al borrar, sin esperar el aviso en tiempo real.
  const removeSale = async (sale: Sale) => {
    await deleteSale(sale);
    const without = (list: Sale[]) => list.filter((other) => other.id !== sale.id);
    setSales(without); setPendingSales(without); setPayments(without);
  };
  const removeExpense = async (expense: Expense) => { await deleteExpense(expense); setExpenses((list) => list.filter((other) => other.id !== expense.id)); };
  return <ErpPanel sales={sales} expenses={expenses} costs={costs} recipe={recipe} products={products} prices={{ ...recipe.prices, '10 ML': settings.price10, '30 ML': settings.price30, '50 ML': settings.price50 }} month={month} setMonth={setMonth} loading={loaded.month !== month || !loaded.sales || !loaded.expenses || !loaded.payments || !loaded.configuration || !openingLoaded} error={periodError || configurationError} configurationReady={loaded.configuration} onSaveSale={saveSale} onSaveExpense={saveExpense} onDeleteSale={cajaOnly ? undefined : removeSale} onDeleteExpense={cajaOnly ? undefined : removeExpense} onSaveRecipe={saveCostRecipe} onImport={cajaOnly ? undefined : importLedger} cajaOnly={cajaOnly} cashOpening={cashOpening} previousFlow={previous} onSaveOpening={cajaOnly ? undefined : saveCashOpening} pendingSales={pendingSales} payments={payments} onSubscribeStock={subscribeStock} onSaveStock={saveStockMoves} onEditStock={editStockMove} onDeleteStock={deleteStockMove} />;
}
