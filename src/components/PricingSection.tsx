'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import CatalogImage from './CatalogImage';
import Reveal from './Reveal';

const PricingSection: React.FC = () => {
  const { prices } = useSettings();

  return (
    <section aria-labelledby="formatos" className="bg-aura-ivory py-16 sm:py-28">
      <div className="section-shell grid gap-9 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <Reveal>
          <div className="relative aspect-[5/4] w-full overflow-hidden bg-aura-sand lg:aspect-[4/5]">
            <CatalogImage src="/products/fotos-v1/DD173.jpg" alt="Frasco Äura DD173 de 50 ml con flores blancas, sobre piedra clara y luz de ventana" fill sizes="(min-width: 1024px) 40vw, 100vw" className="object-cover object-[50%_60%]" />
          </div>
        </Reveal>
        <div className="flex flex-col justify-center">
          <Reveal>
            <h2 id="formatos" className="max-w-[13ch] font-luxury text-[clamp(2.6rem,5.8vw,5.4rem)] font-semibold leading-[0.92] tracking-[-0.055em] text-aura-ink">
              Tres tamaños, <span className="text-aura-cognac">el mismo aroma.</span>
            </h2>
            <p className="mt-6 max-w-[48ch] text-sm leading-relaxed text-aura-ink/75 sm:text-base">
              El mismo Extrait de Parfum al 30% en tres tamaños. Probá una inspiración, llevá tu favorita o elegí el formato con mejor rendimiento.
            </p>
          </Reveal>

          <ul className="mt-8 divide-y divide-aura-ink/15 border-y border-aura-ink/15 sm:mt-10">
            {prices.map((item) => {
              const tag = item.favorite ? 'El favorito' : item.bestValue ? 'Mejor rendimiento' : 'Para descubrir';
              return (
                <li key={item.size}>
                  <Link href={`/buscar?size=${item.size.split(' ')[0]}`} className="group grid grid-cols-[1fr_auto_auto] items-center gap-4 py-5 sm:gap-7 sm:py-6">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-3">
                        <span className="font-luxury text-2xl font-semibold tracking-[-0.04em] text-aura-ink transition-colors group-hover:text-aura-cognac sm:text-4xl">{item.size.replace('ML', 'ml')}</span>
                        <span className="text-sm text-aura-cognac">{tag}</span>
                      </span>
                      <span className="mt-1 block text-sm text-aura-ink/70">{item.desc}</span>
                    </span>
                    <span className="font-luxury text-lg font-semibold tracking-[-0.03em] text-aura-ink tabular sm:text-2xl">Gs. {item.price.toLocaleString('es-PY')}</span>
                    <ArrowUpRight size={20} aria-hidden="true" className="text-aura-ink/60 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="mt-5 text-sm text-aura-ink/70">Frascos de cristal con atomizador de alta precisión.</p>
        </div>
      </div>
    </section>
  );
};

export default PricingSection;
