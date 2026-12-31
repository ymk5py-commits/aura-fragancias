import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import CatalogImage from './CatalogImage';
import Reveal from './Reveal';
import { GIFT_CARD_IMAGE } from '../lib/giftCards';

export default function GiftCardBand() {
  return (
    <section aria-labelledby="gift-card" className="bg-aura-sand">
      <div className="section-shell grid items-center gap-8 py-12 sm:py-20 lg:grid-cols-[1fr_1fr] lg:gap-20">
        <Reveal>
          <div className="relative mx-auto aspect-[4/5] w-full max-w-[30rem] overflow-hidden">
            <CatalogImage src={GIFT_CARD_IMAGE} alt="Gift Card Äura: tarjeta marfil con el logo y una cinta bordó" fill sizes="(min-width: 1024px) 480px, 100vw" className="object-cover" />
          </div>
        </Reveal>
        <Reveal delay={90}>
          <h2 id="gift-card" className="max-w-[11ch] font-luxury text-[clamp(2.6rem,5.6vw,5.2rem)] font-semibold leading-[0.93] tracking-[-0.055em] text-aura-wine">Regalá la libertad de elegir.</h2>
          <p className="mt-6 max-w-[38ch] text-base leading-relaxed text-aura-ink/75">Vos elegís el monto. Esa persona, su próxima fragancia.</p>
          <p className="mt-4 text-sm font-semibold text-aura-ink">Gift Card desde Gs. 100.000 · Vigencia: 60 días</p>
          <p className="mt-1 text-sm text-aura-ink/70">Desde la confirmación del pago. Entrega digital.</p>
          <Link href="/gift-card" className="mt-8 inline-flex min-h-12 items-center gap-3 bg-aura-wine px-6 text-sm font-semibold text-white transition-colors hover:bg-aura-ink">
            Crear mi Gift Card <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
