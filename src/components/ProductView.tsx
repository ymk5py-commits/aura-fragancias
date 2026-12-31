'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSettings } from '../context/SettingsContext';
import { useCart } from '../context/CartContext';
import smartImageLoader from '../lib/imageLoader';
import { productArtworkUrl } from '../lib/productArtwork';
import { noteScenes } from '../lib/noteScenes';
import { inspirationLabel, photoAlt } from '../lib/productCodes';
import { isSoldOut, sizeInStock } from '../lib/availability';
import { trackProductView } from '../lib/productEvents';
import { ShoppingBag, Truck, Minus, Plus, ChevronRight } from 'lucide-react';
import { Perfume, Review } from '../types';
import { ProductReviews, Stars } from './Reviews';
import StickyBuyBar from './StickyBuyBar';
import NoteThumbs from './NoteThumbs';
import NotesStage from './NotesStage';
import { summarize } from '../lib/reviewsService';

const IntensityBar = ({ level }: { level: number }) => (
  <div className="flex gap-1.5 justify-start">
    {[1, 2, 3, 4, 5].map((i) => (
      <div key={i} className={`h-[3px] w-6 rounded-full ${i <= level ? 'bg-zinc-800' : 'bg-zinc-200'}`} />
    ))}
  </div>
);

interface ProductViewProps {
  perfume: Perfume;
  initialSize?: string;
  reviews?: Review[];
  description?: string;
  related?: Perfume[];
  breadcrumb?: { genderLabel: string; genderPath: string };
}

const ProductView: React.FC<ProductViewProps> = ({ perfume, initialSize = '30 ML', description, related = [], breadcrumb, reviews = [] }) => {
  const { prices: PRICES } = useSettings();
  const artworkUrl = productArtworkUrl(perfume);
  const notes = noteScenes(perfume);
  const { addToCart } = useCart();
  const [selectedSize, setSelectedSize] = useState<string>(() => sizeInStock(perfume, PRICES.map((p) => p.size), initialSize));
  const soldOut = isSoldOut(perfume, selectedSize);
  const [quantity, setQuantity] = useState(1);
  const [copied, setCopied] = useState(false);
  const buyRef = useRef<HTMLButtonElement | null>(null);
  const trackedView = useRef('');
  const rating = summarize(reviews);
  const selectedPrice = PRICES.find((p) => p.size === selectedSize)?.price || PRICES[1].price;

  // ViewContent (Meta, pool de retargeting DPA) + view_item (GA4) + remarketing.
  useEffect(() => {
    const key = `${perfume.code}:${selectedSize}:${selectedPrice}`;
    if (trackedView.current === key) return;
    trackedView.current = key;
    trackProductView(perfume, selectedPrice, selectedSize);
  }, [perfume, selectedSize, selectedPrice]);

  return (
    <main className="min-h-screen flex-grow bg-aura-ivory pb-20 pt-32 sm:pt-36">
      <div className="section-shell">
        <nav aria-label="Ruta de navegación" className="mb-9 flex flex-wrap items-center gap-1.5 border-b border-aura-ink/12 pb-5 text-[10px] font-bold uppercase tracking-[0.15em] text-aura-ink/50">
          <Link href="/" className="inline-flex min-h-8 items-center hover:text-zinc-900 transition-colors">Inicio</Link>
          <ChevronRight size={12} className="shrink-0" />
          {breadcrumb && (
            <>
              <Link href={breadcrumb.genderPath} className="inline-flex min-h-8 items-center hover:text-zinc-900 transition-colors">{breadcrumb.genderLabel}</Link>
              <ChevronRight size={12} className="shrink-0" />
            </>
          )}
          <span className="font-semibold normal-case tracking-normal text-aura-cognac">{perfume.name}</span>
        </nav>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-16 xl:gap-24">
          <div className="w-full">
            <div className="relative mx-auto aspect-[4/5] w-full max-w-[610px] overflow-hidden bg-aura-sand">
              {artworkUrl ? (
                <Image
                  src={artworkUrl}
                  alt={photoAlt(perfume)}
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 500px"
                  loader={smartImageLoader}
                  className="object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col p-10 sm:p-16 justify-center items-center text-center">
                  <h3 className="text-7xl sm:text-9xl font-luxury font-light text-zinc-900">{perfume.code}</h3>
                  <h4 className="text-3xl sm:text-5xl font-luxury font-bold text-zinc-900 mt-4">{perfume.name}</h4>
                </div>
              )}
            </div>
          </div>

          <div className="flex w-full flex-col">
            <div className="mb-7">
              <span className="mb-4 block text-[10px] font-bold uppercase tracking-[0.22em] text-aura-cognac">Äura / {perfume.code} / {inspirationLabel(perfume)}</span>
              <h1 className="mb-5 max-w-[13ch] font-luxury text-[clamp(3.2rem,6vw,6rem)] font-semibold leading-[0.9] tracking-[-0.06em] text-aura-ink">{perfume.name}</h1>
              {rating.count > 0 && (
                <a href="#resenas" className="mt-3 inline-flex items-center gap-2 text-[12px] text-zinc-600 hover:text-zinc-900">
                  <Stars value={rating.average} /> {rating.average.toFixed(1)} · {rating.count} {rating.count === 1 ? 'reseña' : 'reseñas'}
                </a>
              )}
              <p className="mb-6 text-xs font-semibold uppercase tracking-[0.2em] text-aura-ink/50">{perfume.family}</p>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 border border-aura-ink/12 px-4 py-2">
                  <Truck size={14} className="text-aura-gold-deep" />
                  <span className="text-[9px] font-bold text-zinc-600 uppercase tracking-widest">Delivery gratis desde Gs. 300.000</span>
                </div>
                <div className="flex items-center gap-2 bg-aura-wine px-4 py-2">
                  <span className="text-[9px] font-bold text-white uppercase tracking-widest">ID: {perfume.code}</span>
                </div>
                <button
                  onClick={async () => {
                    // En el celular abre el menú de compartir del sistema (WhatsApp, Instagram…); si no hay, copia el enlace.
                    const url = window.location.href;
                    if (typeof navigator.share === 'function') {
                      try { await navigator.share({ title: `${perfume.name} | Äura Fragancias`, url }); return; }
                      catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; }
                    }
                    try { await navigator.clipboard.writeText(url); } catch { return; }
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className={`flex min-h-11 items-center gap-2 border px-4 py-2 transition-all ${copied ? 'bg-green-50 border-green-200' : 'bg-transparent border-aura-ink/20 hover:border-aura-cognac'}`}
                >
                  <span className={`text-[9px] font-bold uppercase tracking-widest ${copied ? 'text-green-600' : 'text-zinc-600'}`}>{copied ? 'Copiado ✓' : 'Compartir'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-7">
              <div>
                <h4 className="text-[10px] font-bold uppercase tracking-[0.3em] text-zinc-600 mb-6">Presentación</h4>
                <div className="grid grid-cols-3 gap-2 sm:gap-4">
                  {PRICES.map((p) => (
                    <button key={p.size} disabled={isSoldOut(perfume, p.size)} aria-pressed={selectedSize === p.size} onClick={() => { setSelectedSize(p.size); const url = new URL(window.location.href); url.searchParams.set('size', p.size.split(' ')[0]); window.history.replaceState(null, '', url); }} className={`relative min-h-24 border px-1.5 py-4 transition-all duration-300 sm:px-2 ${isSoldOut(perfume, p.size) ? 'cursor-not-allowed border-dashed border-aura-ink/20 text-aura-ink/60' : selectedSize === p.size ? 'border-aura-wine bg-aura-wine text-white' : 'border-aura-ink/15 text-aura-ink/65 hover:border-aura-wine hover:bg-aura-sand'}`}>
                      <span className="text-[10px] font-bold tracking-widest uppercase mb-1 block">{p.size}</span>
                      {isSoldOut(perfume, p.size)
                        ? <span className="text-sm font-semibold">Sin stock</span>
                        : <span className={`font-luxury text-base tabular sm:text-lg ${selectedSize === p.size ? 'text-aura-gold-soft' : 'text-aura-ink'}`}>Gs. {p.price.toLocaleString('es-PY')}</span>}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <p className="flex items-baseline justify-between gap-4 text-sm text-aura-ink/65"><span>{selectedSize} · {quantity} {quantity === 1 ? 'unidad' : 'unidades'}</span><strong className="text-2xl font-semibold text-aura-ink">Gs. {(selectedPrice * quantity).toLocaleString('es-PY')}</strong></p>
                <div className="flex items-center gap-6">
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.3em] text-zinc-600">Cantidad</h4>
                  <div className="flex items-center border border-zinc-100 rounded-sm">
                    <button aria-label="Reducir cantidad" onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="p-4 hover:bg-zinc-50 text-zinc-600"><Minus size={16} /></button>
                    <span className="w-14 text-center text-lg font-bold text-zinc-900 tabular">{quantity}</span>
                    <button aria-label="Aumentar cantidad" onClick={() => setQuantity((q) => q + 1)} className="p-4 hover:bg-zinc-50 text-zinc-600"><Plus size={16} /></button>
                  </div>
                </div>
                <button ref={buyRef} disabled={soldOut} onClick={() => addToCart(perfume, selectedSize, quantity)} className="flex min-h-16 w-full items-center justify-center gap-4 bg-aura-wine px-4 py-4 text-center text-[11px] font-bold uppercase tracking-[0.2em] text-white transition-all hover:bg-aura-ink active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-aura-sand disabled:text-aura-ink/70">
                  {soldOut ? 'Sin stock por ahora' : <><ShoppingBag size={20} /> Agregar al Carrito</>}
                </button>
              </div>
              <div className="grid gap-2 border-b border-aura-ink/15 pb-6 text-xs leading-relaxed text-aura-ink/70">
                <p><strong>Envíos a todo Paraguay.</strong> Gratis desde Gs. 300.000; para otros importes, el costo depende del destino. <Link href="/envios-y-devoluciones" className="text-aura-cognac underline">Ver entregas</Link></p>
                <p><strong>Pagá por transferencia o QR.</strong> También podés coordinar tu compra por WhatsApp.</p>
              </div>
              <dl className="grid grid-cols-2 gap-4 bg-aura-sand p-4 text-sm">
                {perfume.family?.trim() && <div><dt className="mb-2 text-[10px] font-bold uppercase tracking-wider text-aura-cognac">Perfil del aroma</dt><dd>{perfume.family}</dd></div>}
                <div><dt className="mb-2 text-[10px] font-bold uppercase tracking-wider text-aura-cognac">Para acompañarte</dt><dd>{({ Daily: 'Oficina y uso diario', Casual: 'Salidas y encuentros', Night: 'Noche y ocasiones especiales' })[perfume.category]}</dd></div>
              </dl>

              <div className="grid grid-cols-2 gap-6 py-6 border-y border-zinc-100">
                <div className="flex flex-col gap-4">
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.3em] text-zinc-600">Intensidad</h4>
                  <IntensityBar level={perfume.intensity} />
                  <span className="text-xs text-aura-ink/60">{perfume.intensity} de 5</span>
                </div>
                <div className="flex flex-col gap-4">
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.3em] text-zinc-600">Longevidad</h4>
                  <span className="text-xl text-zinc-900 font-bold tracking-[0.2em] uppercase">{perfume.duration}</span>
                </div>
              </div>

              {notes.length > 0 && (
                <div>
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.3em] text-zinc-600 mb-4">Notas Olfativas</h4>
                  <NoteThumbs scenes={notes} />
                </div>
              )}

              {description && (
                <div>
                  <details><summary className="min-h-11 cursor-pointer text-sm font-semibold text-aura-ink">Conocé esta fragancia</summary><p className="mt-4 text-[15px] leading-relaxed text-zinc-600 max-w-prose">{description}</p></details>
                </div>
              )}


            </div>
          </div>
        </div>

        {/* Con una sola foto de ingrediente no hay recorrido que mostrar. */}
        {notes.filter((note) => note.image).length > 1 && (
          <section aria-labelledby="notas" className="mt-16 border-t border-aura-ink/15 pt-9 sm:mt-24 sm:pt-12">
            <h2 id="notas" className="mb-8 font-luxury text-3xl font-semibold tracking-[-0.04em] text-aura-ink sm:mb-12 sm:text-5xl">A qué huele {perfume.name}</h2>
            <NotesStage key={perfume.code} name={perfume.name} scenes={notes.filter((note) => note.image)} bottle={artworkUrl} />
          </section>
        )}

        <p className="mt-9 text-sm text-aura-ink/65">¿Todavía estás eligiendo? <Link href="/guias/elegir-presentacion" className="text-aura-cognac underline">Compará los formatos de 10, 30 y 50 ml</Link></p>
        <ProductReviews productId={perfume.code} productName={perfume.name} reviews={reviews} />

        <StickyBuyBar
          anchor={buyRef}
          price={selectedPrice * quantity}
          hint={`${perfume.name} · ${selectedSize}${quantity > 1 ? ` × ${quantity}` : ''}`}
          soldOut={soldOut}
          onClick={() => addToCart(perfume, selectedSize, quantity)}
        />

        {related.length > 0 && (
          <section aria-labelledby="relacionados" className="mt-20 border-t border-aura-ink/15 pt-9 sm:mt-28">
            <h2 id="relacionados" className="mb-8 font-luxury text-3xl font-semibold tracking-[-0.04em] text-aura-ink sm:text-5xl">
              Seguí explorando.
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-8">
              {related.map((p) => (
                <Link key={p.code} href={`/producto/${p.code}`} className="group block">
                  <div className="relative aspect-[4/5] bg-aura-ivory overflow-hidden border border-zinc-100 group-hover:border-aura-gold/40 transition-all duration-500">
                    {productArtworkUrl(p) && (
                      <Image
                        src={productArtworkUrl(p)}
                        alt={photoAlt(p)}
                        fill
                        sizes="(max-width: 1024px) 50vw, 25vw"
                        loader={smartImageLoader}
                        className="object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                    )}
                  </div>
                  <div className="pt-3 text-center">
                    <span className="text-[8px] font-bold text-aura-gold-deep uppercase tracking-[0.2em] block mb-1">
                      {inspirationLabel(p)}
                    </span>
                    <h3 className="text-[11px] sm:text-xs font-semibold text-zinc-900 uppercase tracking-[0.1em] line-clamp-2 group-hover:text-aura-gold-deep transition-colors">
                      {p.name}
                    </h3>
                  </div>
                  <button
                    disabled={isSoldOut(p, sizeInStock(p, PRICES.map((price) => price.size), PRICES[1].size))}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); addToCart(p, sizeInStock(p, PRICES.map((price) => price.size), PRICES[1].size)); }}
                    className="mt-2 min-h-11 w-full border border-zinc-200 py-2 text-[9px] font-bold tracking-[0.2em] uppercase text-zinc-600 hover:border-aura-ink hover:text-aura-ink transition-colors disabled:border-dashed disabled:hover:border-zinc-200 disabled:hover:text-zinc-600"
                  >
                    {isSoldOut(p, sizeInStock(p, PRICES.map((price) => price.size), PRICES[1].size)) ? 'Sin stock' : 'Agregar'}
                  </button>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
};

export default ProductView;
