'use client';

import { useState } from 'react';
import { ArrowUpRight, Gift, MessageCircle, Smartphone } from 'lucide-react';
import { WHATSAPP_NUMBER } from '../constants';
import { LOYALTY_GOAL, LOYALTY_REWARD } from '../lib/loyalty';

const input = 'w-full border border-aura-ink/20 bg-white px-4 py-3 text-base focus:outline-2 focus:outline-aura-wine sm:text-sm';

export default function LoyaltySignup() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [exists, setExists] = useState(false);

  return <main className="bg-aura-ivory pt-[104px] lg:pt-[98px]">
    <div className="section-shell grid gap-10 py-8 sm:py-14 lg:grid-cols-2 lg:gap-20">
      <div className="self-center">
        <p className="eyebrow mb-4 text-aura-wine">Äura / tarjeta de sellos</p>
        <h1 className="font-luxury text-5xl font-semibold leading-none tracking-[-0.055em] text-aura-wine sm:text-6xl">Tu sexta fragancia trae regalo</h1>
        <p className="mt-5 max-w-lg text-base leading-relaxed text-aura-ink/70">Sumás un sello por cada compra. Con {LOYALTY_GOAL} sellos ganás {LOYALTY_REWARD}. La tarjeta vive en la billetera de tu celular y te avisa cada vez que sumás.</p>
        <ol className="mt-8 grid gap-5 border-t border-aura-ink/15 pt-6 sm:grid-cols-3">{[
          ['01', 'Anotate', 'Con tu nombre y tu celular. Es gratis.'],
          ['02', 'Comprá como siempre', 'En la web, en el local o por WhatsApp, con el mismo celular.'],
          ['03', 'Canjeá tu regalo', `Al completar ${LOYALTY_GOAL} sellos, avisanos y elegí tu decant.`],
        ].map(([n, h, t]) => <li key={n}><span className="text-xs font-bold text-aura-wine">{n}</span><h2 className="mb-1 mt-2 font-luxury text-lg font-semibold">{h}</h2><p className="text-sm leading-relaxed text-aura-ink/65">{t}</p></li>)}</ol>
      </div>
      <form className="space-y-5 self-center bg-white p-6 sm:p-9" noValidate onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true); setError(''); setExists(false);
        try {
          const res = await fetch('/api/wallet/alta', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, phone, consent }) });
          const body = await res.json().catch(() => ({})) as { url?: string; error?: string };
          if (res.ok && body.url) { window.location.assign(body.url); return; }
          setExists(res.status === 409);
          setError(body.error || 'No pudimos crear tu tarjeta. Probá de nuevo en un rato.');
        } catch {
          setError('No hay conexión. Revisá internet y volvé a intentar.');
        } finally {
          setBusy(false);
        }
      }}>
        <h2 className="flex items-center gap-2 font-luxury text-2xl font-semibold text-aura-wine"><Smartphone size={20} aria-hidden /> Pedí tu tarjeta</h2>
        <label className="block text-sm font-semibold">Nombre y apellido<input className={`${input} mt-2`} autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block text-sm font-semibold">Celular<input className={`${input} mt-2`} type="tel" inputMode="tel" autoComplete="tel" required placeholder="0981 123 456" value={phone} onChange={(e) => setPhone(e.target.value)} /><span className="mt-2 block text-xs font-normal text-aura-ink/60">Usá el mismo celular con el que comprás: así los sellos se suman solos.</span></label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4 accent-aura-wine" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>Acepto recibir novedades de Äura en mi billetera (como mucho una por semana). Para dejar de recibirlas, borro la tarjeta del celular.</span></label>
        {error && <div role="alert" className="space-y-3 bg-red-50 p-3 text-sm text-red-800"><p>{error}</p>{exists && <a href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Hola! Quiero que me reenvíen mi tarjeta de sellos Äura.')}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 bg-aura-wine px-4 text-xs font-semibold text-white"><MessageCircle size={15} aria-hidden /> Escribir por WhatsApp</a>}</div>}
        <button disabled={busy} className="flex min-h-14 w-full items-center justify-between bg-aura-wine px-5 text-sm font-semibold text-white transition-colors hover:bg-aura-ink disabled:opacity-60"><span className="flex items-center gap-2"><Gift size={18} aria-hidden /> {busy ? 'Creando tu tarjeta…' : 'Quiero mi tarjeta'}</span><ArrowUpRight size={18} aria-hidden /></button>
        <p className="text-xs leading-relaxed text-aura-ink/60">Guardamos solo tu nombre, tu celular y tus sellos. Si querés que borremos tus datos, escribinos por WhatsApp.</p>
      </form>
    </div>
  </main>;
}
