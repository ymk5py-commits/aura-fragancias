import Hero from '../../components/Hero';
import FeatureSection from '../../components/FeatureSection';
import PricingSection from '../../components/PricingSection';
import Wholesale from '../../components/Wholesale';
import TechnicalSection from '../../components/TechnicalSection';
import HomeFaq from '../../components/HomeFaq';
import Reveal from '../../components/Reveal';
import ProductCard from '../../components/ProductCard';
import ScentFamilies from '../../components/ScentFamilies';
import InspirationsMarquee from '../../components/InspirationsMarquee';
import AsciiEditorial from '../../components/AsciiEditorial';
import Link from 'next/link';
import GuideLinks from '../../components/GuideLinks';
import FlipGallery from '../../components/FlipGallery';
import { productArtworkUrl } from '../../lib/productArtwork';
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
    .map((p) => ({ src: productArtworkUrl(p), alt: `${p.name}, inspiración ${p.inspiration}`, title: p.name, note: `Inspiración ${p.inspiration} · ${p.family.toLowerCase()}`, href: `/producto/${p.code}` }));

  return (
    <main>
      <Hero title={settings.heroTitle} subtitle={settings.heroSubtitle} image={settings.heroImage} />

      <section id="top-ventas" className="relative py-10 sm:py-24 bg-aura-ivory scroll-mt-24 aura-grid overflow-hidden">
        <div className="section-shell relative">
          <Reveal className="mb-7 sm:mb-12 grid gap-7 md:grid-cols-[1fr_auto] md:items-end">
            <div>
              <span className="eyebrow mb-4">Elegidos por nuestros clientes</span>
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
          </div>
        </div>
      </section>

      {gallery.length === 5 && (
        <section className="bg-aura-ink py-16 text-aura-ivory sm:py-28" aria-labelledby="home-gallery">
          <div className="section-shell">
            <div className="mb-12 grid gap-6 sm:mb-20 md:grid-cols-[1fr_auto] md:items-end">
              <div>
                <span className="eyebrow mb-4" style={{ color: "var(--color-aura-gold)" }}>Para descubrir</span>
                <h2 id="home-gallery" className="max-w-3xl text-[clamp(2.1rem,6vw,5rem)] font-luxury font-semibold leading-[0.95] tracking-[-0.045em]">
                  Más allá de los <span className="text-aura-gold">favoritos.</span>
                </h2>
              </div>
              <Link href="/buscar" className="group inline-flex min-h-11 items-center gap-2 border-b border-aura-ivory/30 text-[10px] font-bold uppercase tracking-[0.16em] transition-colors hover:border-aura-gold hover:text-aura-gold">
                Ver todo el catálogo
                <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
            <FlipGallery items={gallery} />
          </div>
        </section>
      )}

      {publicReviews.length > 0 && <section className="bg-aura-sand py-12 sm:py-20" aria-labelledby="home-reviews"><div className="section-shell"><span className="eyebrow mb-4">Experiencias de nuestros clientes</span><h2 id="home-reviews" className="mb-8 font-luxury text-3xl font-semibold sm:text-5xl">Así se vive Äura.</h2><div className="grid gap-4 md:grid-cols-3">{publicReviews.map((r) => <div key={r.id}><ReviewCard review={r} /><Link href={`/producto/${r.productId}#resenas`} className="mt-3 inline-flex min-h-11 items-center text-sm text-aura-cognac underline">Conocer la fragancia</Link></div>)}</div></div></section>}
      <InspirationsMarquee />
      <AsciiEditorial />
      <FeatureSection />
      <ScentFamilies />
      <PricingSection />
      <Wholesale />
      <TechnicalSection />
      <GuideLinks />
      <HomeFaq />
    </main>
  );
}