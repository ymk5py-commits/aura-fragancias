import Hero from '../../components/Hero';
import PricingSection from '../../components/PricingSection';
import Wholesale from '../../components/Wholesale';
import TechnicalSection from '../../components/TechnicalSection';
import HomeFaq from '../../components/HomeFaq';
import Reveal from '../../components/Reveal';
import ProductCard from '../../components/ProductCard';
import ScentFamilies from '../../components/ScentFamilies';
import InspirationsMarquee from '../../components/InspirationsMarquee';
import Moments from '../../components/Moments';
import GiftCardBand from '../../components/GiftCardBand';
import Link from 'next/link';
import GuideLinks from '../../components/GuideLinks';
import FlipGallery from '../../components/FlipGallery';
import { productArtworkUrl } from '../../lib/productArtwork';
import { inspirationLabel, photoAlt } from '../../lib/productCodes';
import { ReviewCard } from '../../components/Reviews';
import { getApprovedReviews } from '../../lib/server/reviews';
import { ArrowRight } from 'lucide-react';
import { getVisibleProducts, getSettings } from '../../lib/serverData';
import { SALES_BY_CODE, TOP_SELLERS_COUNT } from '../../constants';

export default async function HomePage() {
  const [products, settings, reviews] = await Promise.all([getVisibleProducts(), getSettings(), getApprovedReviews()]);

  const publicReviews = reviews.filter((r) => products.some((p) => p.code === r.productId)).slice(0, 3);
  const bestSellers = [...products]
    .map((p) => ({ p, score: (p.salesScore || 0) || SALES_BY_CODE[p.code] || (p.badge === 'Bestseller' ? 1 : 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_SELLERS_COUNT)
    .map((x) => x.p);
  // Galería: primero las novedades y después el resto del catálogo que no está en Top Ventas; cinco (visor + 4 miniaturas).
  const shown = new Set(bestSellers.map((p) => p.code));
  const gallery = [...products.filter((p) => p.badge === 'New'), ...products]
    .filter((p, i, list) => !shown.has(p.code) && list.findIndex((q) => q.code === p.code) === i)
    .slice(0, 5)
    .map((p) => ({ src: productArtworkUrl(p), alt: photoAlt(p), title: p.name, note: [inspirationLabel(p), p.family.toLowerCase()].filter(Boolean).join(' · '), href: `/producto/${p.code}` }));

  return (
    <main>
      <Hero title={settings.heroTitle} subtitle={settings.heroSubtitle} image={settings.heroImage} />

      <section id="top-ventas" className="relative py-10 sm:py-24 bg-aura-ivory scroll-mt-24 overflow-hidden">
        <div className="section-shell relative">
          <Reveal className="mb-7 sm:mb-12 grid gap-7 md:grid-cols-[1fr_auto] md:items-end">
            <div>
              <h2 className="max-w-3xl text-[clamp(2.35rem,7vw,6.4rem)] font-luxury font-semibold leading-[0.92] tracking-[-0.055em] text-aura-ink">
                Los aromas que dejan <span className="text-aura-cognac">huella.</span>
              </h2>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-3 md:justify-end">
              {[
                { label: 'Hombres', href: '/hombres' },
                { label: 'Mujeres', href: '/mujeres' },
                { label: 'Unisex', href: '/unisex' },
              ].map(({ label, href }) => (
                <Link key={href} href={href} className="group inline-flex min-h-11 items-center gap-2 border-b border-aura-ink/30 text-[10px] font-bold uppercase tracking-[0.16em] text-aura-ink transition-colors hover:border-aura-cognac hover:text-aura-cognac">
                  {label}
                  <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
                </Link>
              ))}
            </div>
          </Reveal>

          {bestSellers.length > 0 && (
            <Reveal className="mb-5 sm:mb-8">
              <ProductCard perfume={bestSellers[0]} rank={1} featured />
            </Reveal>
          )}

          <div className="mt-8 grid grid-cols-1 gap-x-3 gap-y-9 min-[360px]:grid-cols-2 sm:gap-x-7 sm:gap-y-12 lg:grid-cols-4">
            {bestSellers.slice(1).map((p, i) => (
              <Reveal key={p.code} delay={(i % 4) * 70}>
                <ProductCard perfume={p} rank={i + 2} />
              </Reveal>
            ))}
            {/* Completa la última fila cuando los más vendidos no la llenan. */}
            {bestSellers.length > 1 && bestSellers.length % 4 !== 1 && (
              <Link href="/buscar" className="group flex min-h-44 flex-col justify-between bg-aura-wine p-5 text-white transition-colors hover:bg-aura-ink sm:p-7">
                <span className="font-luxury text-2xl font-semibold leading-[1.02] tracking-[-0.04em] sm:text-4xl">Ver las {products.length} fragancias</span>
                <ArrowRight size={24} className="self-end transition-transform duration-300 group-hover:translate-x-1.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </section>

      <Moments />

      {gallery.length === 5 && (
        <section className="bg-aura-ivory py-16 text-aura-ink sm:py-28" aria-labelledby="home-gallery">
          <div className="section-shell">
            <div className="mb-12 grid gap-6 sm:mb-20 md:grid-cols-[1fr_auto] md:items-end">
              <div>
                <h2 id="home-gallery" className="max-w-3xl text-[clamp(2.1rem,6vw,5rem)] font-luxury font-semibold leading-[0.95] tracking-[-0.045em]">
                  Más allá de los <span className="text-aura-cognac">favoritos.</span>
                </h2>
              </div>
              <Link href="/buscar" className="group inline-flex min-h-11 items-center gap-2 border-b border-aura-ink/30 text-[10px] font-bold uppercase tracking-[0.16em] transition-colors hover:border-aura-cognac hover:text-aura-cognac">
                Ver todo el catálogo
                <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
            <FlipGallery items={gallery} />
          </div>
        </section>
      )}

      {publicReviews.length > 0 && <section className="bg-aura-sand py-12 sm:py-20" aria-labelledby="home-reviews"><div className="section-shell"><h2 id="home-reviews" className="mb-8 font-luxury text-3xl font-semibold sm:text-5xl">Así se vive Äura.</h2><div className="grid gap-4 md:grid-cols-3">{publicReviews.map((r) => <div key={r.id}><ReviewCard review={r} /><Link href={`/producto/${r.productId}#resenas`} className="mt-3 inline-flex min-h-11 items-center text-sm text-aura-cognac underline">Conocer la fragancia</Link></div>)}</div></div></section>}
      <GiftCardBand />
      <InspirationsMarquee />
      <TechnicalSection />
      <ScentFamilies />
      <PricingSection />
      <Wholesale />
      <GuideLinks />
      <HomeFaq />
    </main>
  );
}