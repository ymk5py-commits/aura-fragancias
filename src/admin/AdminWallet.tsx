'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Gift, MessageCircle, Minus, Plus, RefreshCw, Search, Send, Trash2, Wallet } from 'lucide-react';
import { LOYALTY_GOAL, LOYALTY_REWARD, PROMO_BODY_MAX, PROMO_TITLE_MAX, validatePromo } from '../lib/loyalty';
import { normalizePhone } from '../lib/validation';
import {
  adjustStamps, deleteMember, redeemReward, retryOutbox, sendPromo, stampSale, walletLink, walletMember, walletMembers, walletSummary,
  type WalletEvent, type WalletMember, type WalletSummary,
} from '../lib/walletService';

const input = 'w-full border border-zinc-200 bg-white px-3 py-3 text-sm focus:outline-aura-wine';
const button = 'inline-flex min-h-11 items-center gap-2 border border-zinc-200 px-3 text-xs disabled:opacity-40';
const primary = 'inline-flex min-h-11 items-center gap-2 bg-aura-wine px-4 text-xs font-semibold text-white disabled:opacity-40';
const date = (value: string | number) => new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
const EVENT_LABEL: Record<string, string> = { alta: 'Se anotó', 'pedido-web': 'Pedido web', venta: 'Venta de Caja', 'premio-canjeado': 'Premio canjeado', 'pedido-anulado': 'Pedido anulado', ajuste: 'Ajuste' };
const newId = () => crypto.randomUUID();

export default function AdminWallet() {
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState<WalletMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<{ member: WalletMember; events: WalletEvent[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [warn, setWarn] = useState('');
  const [busy, setBusy] = useState(false);
  const [saleId, setSaleId] = useState('');
  const [reason, setReason] = useState('');
  const [confirmPhone, setConfirmPhone] = useState('');
  const [promo, setPromo] = useState({ title: '', body: '' });
  const ops = useRef<Record<string, string>>({});

  const opId = (key: string) => (ops.current[key] ??= newId());
  const doneOp = (key: string) => { delete ops.current[key]; };

  const loadSummary = useCallback(() => walletSummary().then(setSummary).catch((e: Error) => setError(e.message)), []);
  const search = useCallback(async (q: string) => {
    setLoading(true);
    try { setMembers(await walletMembers(q)); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, []);
  const open = useCallback(async (id: string) => {
    setError(''); setNotice(''); setSaleId(''); setReason(''); setConfirmPhone(''); ops.current = {};
    try { setSelected(await walletMember(id)); } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { loadSummary(); search(''); }, [loadSummary, search]);
  useEffect(() => { const t = setTimeout(() => search(query), 300); return () => clearTimeout(t); }, [query, search]);

  async function act(run: () => Promise<unknown>, ok: string) {
    if (busy || !selected) return;
    setBusy(true); setError(''); setNotice(''); setWarn('');
    try { await run(); await Promise.all([open(selected.member.id), loadSummary(), search(query)]); setNotice(ok); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function copyLink(member: WalletMember, whatsapp: boolean) {
    setError(''); setNotice('');
    try {
      const url = await walletLink('loyalty', member.id);
      if (whatsapp) {
        const phone = normalizePhone(member.phone);
        const text = `¡Hola ${member.name.split(' ')[0]}! Esta es tu tarjeta de sellos Äura: ${url}\nGuardala en tu celular y sumá un sello por cada compra.`;
        window.open(`https://wa.me/595${phone?.slice(1)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      } else {
        await navigator.clipboard.writeText(url);
        setNotice('Enlace copiado.');
      }
    } catch (e) { setError((e as Error).message); }
  }

  const promoError = promo.title || promo.body ? validatePromo(promo.title, promo.body) : null;
  const promoLocked = Boolean(summary && summary.nextPromoAt > Date.now());
  const m = selected?.member;

  return <div className="space-y-6">
    <div><p className="eyebrow text-aura-wine">Fidelidad Äura</p><h2 className="mt-2 font-luxury text-3xl font-semibold tracking-tight">Billetera</h2><p className="mt-2 text-sm text-zinc-600">Tarjeta de sellos: {LOYALTY_GOAL} sellos = {LOYALTY_REWARD}. Los pedidos web confirmados suman solos; las ventas del local o de WhatsApp se suman acá con el número de venta de Caja.</p></div>
    {summary && !summary.enabled.any && <p role="status" className="border-l-2 border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-900">La billetera está apagada: falta configurar WALLET_SECRET (ver docs/BILLETERA.md). Los sellos se guardan igual.</p>}
    {summary?.enabled.any && (!summary.enabled.apple || !summary.enabled.google) && <p className="border-l-2 border-aura-gold bg-aura-ivory px-4 py-3 text-xs text-zinc-600">{!summary.enabled.apple && 'Apple Wallet no está configurado (hace falta la cuenta de desarrollador de Apple). '}{!summary.enabled.google && 'Google Wallet no está configurado. '}Ver docs/BILLETERA.md.</p>}
    <div className="grid gap-3 sm:grid-cols-4">{[
      ['Miembros', summary?.members], ['Premios por canjear', summary?.rewardsPending], ['iPhones con la tarjeta', summary?.appleDevices], ['Avisos pendientes', summary?.outboxPending],
    ].map(([label, value]) => <div key={String(label)} className="border border-zinc-200 bg-white p-5"><p className="text-xs text-zinc-500">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value ?? '—'}</p></div>)}</div>
    {summary && summary.outboxPending > 0 && <div className="flex flex-wrap items-center gap-3 border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
      <p className="flex-1">Hay avisos sin mandar.{summary.outboxErrors[0] && <> Último error: {summary.outboxErrors[0].error}</>}</p>
      <button type="button" className={button} disabled={busy} onClick={async () => { setBusy(true); try { await retryOutbox(); setNotice('Reintentando. Recargá en unos segundos.'); setTimeout(loadSummary, 3000); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}><RefreshCw size={14} /> Reintentar</button>
    </div>}
    {error && <p role="alert" className="bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    {warn && <p role="alert" className="bg-amber-50 p-3 text-sm text-amber-900">{warn}</p>}

    <label className="relative block max-w-lg"><span className="sr-only">Buscar miembro</span><Search size={16} className="absolute left-3 top-4 text-zinc-400" /><input className={`${input} pl-9`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Celular o nombre" /></label>
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.2fr]">
      <div className="divide-y divide-zinc-200 border border-zinc-200 bg-white">
        {loading && !members.length ? <p className="p-6 text-sm">Cargando miembros…</p>
          : members.length === 0 ? <div className="p-8 text-center text-zinc-500"><Wallet className="mx-auto mb-3" /><p className="text-sm">{query ? 'Nadie coincide con la búsqueda.' : 'Todavía no se anotó nadie. Compartí aurafragancias.store/tarjeta.'}</p></div>
          : members.map((item) => <button type="button" key={item.id} onClick={() => open(item.id)} className={`block w-full p-5 text-left ${m?.id === item.id ? 'bg-aura-ivory' : 'hover:bg-zinc-50'}`}>
            <span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{item.name}</span><span className="text-xs tabular-nums text-aura-wine">{item.stamps}/{LOYALTY_GOAL}{item.rewardsAvailable > 0 && ` · ${item.rewardsAvailable} premio${item.rewardsAvailable > 1 ? 's' : ''}`}</span></span>
            <span className="mt-1 block text-xs text-zinc-500">{item.phone}</span>
          </button>)}
      </div>

      {m && selected && <section className="space-y-5 border border-zinc-200 bg-white p-5 sm:p-7">
        <div><h3 className="font-luxury text-2xl font-semibold">{m.name}</h3><p className="text-sm text-zinc-500">{m.phone} · desde {date(m.createdAt)}</p></div>
        <div className="flex flex-wrap items-center gap-4 bg-aura-ivory p-4"><p className="text-sm"><span className="text-2xl font-semibold tabular-nums">{m.stamps}</span> de {LOYALTY_GOAL} sellos</p><p className="text-sm">Premios por canjear: <strong>{m.rewardsAvailable}</strong></p><p className="text-xs text-zinc-500">Canjeados: {m.rewardsRedeemed}</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => copyLink(m, false)}><Copy size={14} /> Copiar enlace de la tarjeta</button>
          <button type="button" className={button} onClick={() => copyLink(m, true)}><MessageCircle size={14} /> Enviar por WhatsApp</button>
          <button type="button" className={primary} disabled={busy || m.rewardsAvailable === 0} onClick={() => act(async () => { await redeemReward(m.id, opId('redeem')); doneOp('redeem'); }, 'Premio canjeado.')}><Gift size={14} /> Canjear premio</button>
        </div>

        <form className="space-y-2 border-t border-zinc-200 pt-5" onSubmit={(e) => { e.preventDefault(); act(async () => { const r = await stampSale(m.id, saleId.trim()); setSaleId(''); if (!r.changed) throw new Error('Esa venta ya había sumado su sello.'); if (r.phoneMatches === false) setWarn('Ojo: el celular de esa venta no es el de este miembro. Si fue un error, usá «Restar 1».'); }, 'Sello sumado.'); }}>
          <h4 className="text-sm font-semibold">Sumar sello por una venta del local o de WhatsApp</h4>
          <p className="text-xs text-zinc-500">Primero registrá la venta en Caja y copiá su número. Una venta suma un solo sello.</p>
          <div className="flex gap-2"><input className={input} required maxLength={128} value={saleId} onChange={(e) => setSaleId(e.target.value)} placeholder="Número de venta de Caja" /><button className={primary} disabled={busy || !saleId.trim()}><Plus size={14} /> Sumar</button></div>
        </form>

        <div className="space-y-2 border-t border-zinc-200 pt-5">
          <h4 className="text-sm font-semibold">Ajustar sellos</h4>
          <p className="text-xs text-zinc-500">Para corregir errores, por ejemplo una venta de Caja anulada.</p>
          <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo del ajuste" />
          <div className="flex gap-2">
            <button type="button" className={button} disabled={busy || !reason.trim()} onClick={() => act(async () => { await adjustStamps(m.id, 1, reason, opId('adj+')); doneOp('adj+'); setReason(''); }, 'Se sumó un sello.')}><Plus size={14} /> Sumar 1</button>
            <button type="button" className={button} disabled={busy || !reason.trim()} onClick={() => act(async () => { await adjustStamps(m.id, -1, reason, opId('adj-')); doneOp('adj-'); setReason(''); }, 'Se restó un sello.')}><Minus size={14} /> Restar 1</button>
          </div>
        </div>

        <div className="border-t border-zinc-200 pt-4"><h4 className="mb-3 text-sm font-semibold">Movimientos</h4>
          {selected.events.map((ev) => <p key={ev.id} className="mb-2 flex justify-between gap-3 text-xs"><span>{EVENT_LABEL[ev.kind] ?? ev.kind}{ev.reference && ` · ${ev.reference}`}{ev.delta !== 0 && <strong className="ml-1">{ev.delta > 0 ? '+1' : '−1'}</strong>}</span><span className="shrink-0 text-zinc-500">{date(ev.createdAt)}</span></p>)}
        </div>

        <details className="border-t border-zinc-200 pt-4 text-xs">
          <summary className="cursor-pointer font-semibold text-red-700">Borrar datos de este miembro</summary>
          <p className="mt-3 text-zinc-600">Solo si la persona lo pide. Se borran su nombre, su celular y sus sellos; la tarjeta deja de funcionar. No se puede deshacer. Para confirmar, escribí su celular.</p>
          <div className="mt-3 flex gap-2"><input className={input} value={confirmPhone} onChange={(e) => setConfirmPhone(e.target.value)} placeholder={m.phone} /><button type="button" className="inline-flex min-h-11 items-center gap-2 bg-red-700 px-3 text-xs font-semibold text-white disabled:opacity-40" disabled={busy || !confirmPhone} onClick={async () => {
            if (busy) return;
            setBusy(true); setError(''); setNotice('');
            try { await deleteMember(m.id, confirmPhone); setSelected(null); setNotice('Datos borrados.'); await Promise.all([loadSummary(), search(query)]); }
            catch (err) { setError((err as Error).message); }
            finally { setBusy(false); }
          }}><Trash2 size={14} /> Borrar</button></div>
        </details>
      </section>}
    </div>

    <form className="max-w-2xl space-y-3 border border-zinc-200 bg-white p-5 sm:p-7" onSubmit={async (e) => {
      e.preventDefault();
      if (busy || promoError || promoLocked) return;
      if (!window.confirm(`¿Mandar «${promo.title}» a todos los que tienen la tarjeta? Solo se puede una por semana.`)) return;
      setBusy(true); setError(''); setNotice('');
      try { await sendPromo(promo.title, promo.body); setPromo({ title: '', body: '' }); setNotice('Novedad enviada. En unos segundos vas a ver a cuántos llegó.'); setTimeout(loadSummary, 4000); await loadSummary(); }
      catch (err) { setError((err as Error).message); }
      finally { setBusy(false); }
    }}>
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Send size={15} /> Mandar novedad a la pantalla del celular</h3>
      <p className="text-xs text-zinc-500">Llega a todos los que guardaron la tarjeta de sellos. Como mucho una por semana. No nombres marcas ni modelos de otras empresas (ley de Paraguay).</p>
      {summary?.lastPromo && <p className="text-xs text-zinc-500">Última: «{summary.lastPromo.title}» el {date(summary.lastPromo.createdAt)} · llegó a {summary.lastPromo.recipients}.</p>}
      {promoLocked && summary && <p className="text-xs font-semibold text-amber-800">La próxima se habilita el {date(summary.nextPromoAt)}.</p>}
      <label className="block text-xs">Título <span className="text-zinc-400">({promo.title.length}/{PROMO_TITLE_MAX})</span><input className={`${input} mt-1`} maxLength={PROMO_TITLE_MAX} value={promo.title} onChange={(e) => setPromo({ ...promo, title: e.target.value })} disabled={promoLocked} /></label>
      <label className="block text-xs">Texto <span className="text-zinc-400">({promo.body.length}/{PROMO_BODY_MAX})</span><textarea className={`${input} mt-1 resize-none`} rows={3} maxLength={PROMO_BODY_MAX} value={promo.body} onChange={(e) => setPromo({ ...promo, body: e.target.value })} disabled={promoLocked} /></label>
      {promoError && <p className="text-xs text-red-700">{promoError}</p>}
      <button className={primary} disabled={busy || promoLocked || !promo.title || !promo.body || Boolean(promoError) || !summary?.enabled.any}><Send size={14} /> Mandar novedad</button>
    </form>
  </div>;
}
