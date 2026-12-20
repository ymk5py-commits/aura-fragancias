import { CalendarDays, Gift, MessageCircle, Sparkles, Wallet } from 'lucide-react';
import { WHATSAPP_NUMBER } from '../constants';
import { giftCardState, type GiftCard } from '../lib/giftCards';
import { LOYALTY_GOAL, LOYALTY_REWARD } from '../lib/loyalty';

type Links = { apple?: string; google?: string };
type LoyaltyView = { name: string; stamps: number; rewardsAvailable: number };

const money = (n: number) => `Gs. ${n.toLocaleString('es-PY')}`;
const date = (t: number) => new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', dateStyle: 'long' }).format(t);
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

function WalletButtons({ links, what }: { links: Links; what: string }) {
  if (!links.apple && !links.google) {
    return <p className="border-l-2 border-aura-gold bg-white px-4 py-3 text-sm leading-relaxed text-aura-ink/75">Muy pronto vas a poder guardar {what} en la billetera de tu celular. Mientras tanto, guardá este enlace: siempre muestra los datos al día.</p>;
  }
  return <div className="grid gap-3 sm:grid-cols-2">
    {links.apple && <a href={links.apple} className="flex min-h-14 items-center justify-center gap-2 bg-black px-5 text-sm font-semibold text-white transition-colors hover:bg-aura-ink"><Wallet size={18} aria-hidden /> Agregar a Apple Wallet</a>}
    {links.google && <a href={links.google} className="flex min-h-14 items-center justify-center gap-2 border border-aura-ink bg-white px-5 text-sm font-semibold text-aura-ink transition-colors hover:bg-aura-ivory"><Wallet size={18} aria-hidden /> Agregar a Google Wallet</a>}
  </div>;
}

function Stamps({ stamps }: { stamps: number }) {
  return <ol className="grid grid-cols-6 gap-2 sm:gap-3" aria-label={`${stamps} de ${LOYALTY_GOAL} sellos`}>
    {Array.from({ length: LOYALTY_GOAL }, (_, i) => <li key={i} className={`flex aspect-square items-center justify-center rounded-full font-luxury text-lg ${i < stamps ? 'bg-aura-gold text-aura-wine' : 'border border-dashed border-aura-gold/70 text-transparent'}`} aria-hidden>Ä</li>)}
  </ol>;
}

export function LoyaltyWalletCard({ member, links }: { member: LoyaltyView; links: Links }) {
  return <main className="bg-aura-ivory pt-[104px] lg:pt-[98px]">
    <div className="section-shell grid gap-8 py-8 sm:py-14 lg:grid-cols-2 lg:gap-16">
      <section aria-label="Tu tarjeta" className="self-start bg-aura-wine p-6 text-aura-ivory sm:p-9">
        <div className="flex items-baseline justify-between gap-4">
          <p className="eyebrow text-aura-gold">Tarjeta de sellos</p>
          <p className="text-xs text-aura-ivory/70">Premios: <span className="font-semibold text-aura-ivory">{member.rewardsAvailable}</span></p>
        </div>
        <h1 className="mt-4 font-luxury text-4xl font-semibold leading-none tracking-[-0.04em] sm:text-5xl">Hola, {firstName(member.name)}</h1>
        <div className="mt-8"><Stamps stamps={member.stamps} /></div>
        <p className="mt-5 text-sm text-aura-ivory/80">{member.stamps} de {LOYALTY_GOAL} sellos. Con {LOYALTY_GOAL} ganás {LOYALTY_REWARD}.</p>
        {member.rewardsAvailable > 0 && <p className="mt-4 flex items-center gap-2 bg-aura-ivory/10 px-4 py-3 text-sm"><Sparkles size={16} aria-hidden /> Tenés {member.rewardsAvailable === 1 ? 'un premio' : `${member.rewardsAvailable} premios`} para canjear. Avisanos en tu próxima compra.</p>}
      </section>
      <div className="self-center space-y-6">
        <div>
          <p className="eyebrow mb-3 text-aura-wine">Äura / tu tarjeta</p>
          <h2 className="font-luxury text-3xl font-semibold tracking-tight text-aura-wine">Guardala en tu celular</h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-aura-ink/70">Cada sello y cada premio te llegan como aviso. También las novedades de Äura, como mucho una por semana.</p>
        </div>
        <WalletButtons links={links} what="tu tarjeta" />
        <ul className="grid gap-3 border-t border-aura-ink/15 pt-5 text-xs text-aura-ink/70">
          <li className="flex items-center gap-2"><Gift size={15} aria-hidden /> Sumás un sello por compra en la web, en el local o por WhatsApp.</li>
          <li className="flex items-center gap-2"><MessageCircle size={15} aria-hidden /> ¿Un sello no aparece? <a className="underline" href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noopener noreferrer">Escribinos por WhatsApp</a>.</li>
        </ul>
      </div>
    </div>
  </main>;
}

export function GiftWalletCard({ card, links }: { card: GiftCard; links: Links }) {
  const state = giftCardState(card);
  const active = state === 'Activa';
  return <main className="bg-aura-ivory pt-[104px] lg:pt-[98px]">
    <div className="section-shell grid gap-8 py-8 sm:py-14 lg:grid-cols-2 lg:gap-16">
      <section aria-label="Tu Gift Card" className="self-start bg-aura-wine p-6 text-aura-ivory sm:p-9">
        <div className="flex items-baseline justify-between gap-4">
          <p className="eyebrow text-aura-gold">Gift Card Äura</p>
          <p className={`text-xs font-semibold ${active ? 'text-aura-gold' : 'text-aura-ivory/70'}`}>{state}</p>
        </div>
        <p className="mt-6 text-xs uppercase tracking-widest text-aura-ivory/70">Saldo</p>
        <h1 className="mt-1 font-luxury text-5xl font-semibold leading-none tracking-[-0.04em] tabular-nums">{money(card.balance)}</h1>
        <dl className="mt-7 grid grid-cols-2 gap-4 text-sm">
          <div><dt className="text-xs text-aura-ivory/60">Para</dt><dd className="mt-1">{card.recipient || 'A definir'}</dd></div>
          <div><dt className="text-xs text-aura-ivory/60">De</dt><dd className="mt-1">{card.sender || card.customer}</dd></div>
          <div><dt className="text-xs text-aura-ivory/60">Monto</dt><dd className="mt-1 tabular-nums">{money(card.amount)}</dd></div>
          <div><dt className="text-xs text-aura-ivory/60">Vence</dt><dd className="mt-1">{date(card.expiresAt)}</dd></div>
        </dl>
        {card.message && <p className="mt-6 whitespace-pre-wrap border-t border-aura-ivory/15 pt-5 text-sm text-aura-ivory/85">“{card.message}”</p>}
      </section>
      <div className="self-center space-y-6">
        <div>
          <p className="eyebrow mb-3 text-aura-wine">Äura / regalos</p>
          <h2 className="font-luxury text-3xl font-semibold tracking-tight text-aura-wine">{active ? 'Guardala en tu celular' : 'Esta Gift Card ya no está activa'}</h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-aura-ink/70">{active ? 'El saldo se actualiza solo después de cada compra y te avisa en la pantalla del celular.' : 'Si creés que es un error, escribinos por WhatsApp con el código de pedido.'}</p>
        </div>
        {active && <WalletButtons links={links} what="tu Gift Card" />}
        <div className="bg-white p-4">
          <p className="text-xs text-zinc-500">Código de canje</p>
          <p className="mt-1 break-all font-mono text-sm">{card.code}</p>
          <p className="mt-2 text-xs text-zinc-500">Pedido {card.orderCode}</p>
        </div>
        <ul className="grid gap-3 border-t border-aura-ink/15 pt-5 text-xs text-aura-ink/70">
          <li className="flex items-center gap-2"><CalendarDays size={15} aria-hidden /> Vigencia de 60 días desde la confirmación del pago.</li>
          <li className="flex items-center gap-2"><MessageCircle size={15} aria-hidden /> Para usarla, <a className="underline" href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noopener noreferrer">escribinos por WhatsApp</a> con el código y las fragancias que elegiste.</li>
        </ul>
      </div>
    </div>
  </main>;
}
