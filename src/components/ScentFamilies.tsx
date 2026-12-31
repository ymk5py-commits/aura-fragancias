'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import smartImageLoader from '../lib/imageLoader';
import { noteScene } from '../lib/noteScenes';
import Reveal from './Reveal';

const FAMILIES = [
  { name: 'Cítrica', desc: 'Frescura luminosa que despierta los sentidos al instante.', notes: ['Bergamota', 'Limón', 'Pomelo', 'Mandarina'] },
  { name: 'Floral', desc: 'Elegancia romántica, el corazón femenino de la perfumería.', notes: ['Rosa', 'Jazmín', 'Peonía', 'Flor de azahar'] },
  { name: 'Amaderada', desc: 'Calidez profunda y envolvente que perdura en la piel.', notes: ['Sándalo', 'Cedro', 'Vetiver', 'Pachulí'] },
  { name: 'Oriental', desc: 'Sensualidad cálida y misteriosa para la noche.', notes: ['Vainilla', 'Ámbar', 'Incienso', 'Haba tonka'] },
  { name: 'Aromática', desc: 'Carácter fresco y sofisticado, frescura con temple.', notes: ['Lavanda', 'Salvia', 'Menta', 'Romero'] },
  { name: 'Gourmand', desc: 'Dulzura golosa e irresistible, una adicción elegante.', notes: ['Caramelo', 'Cacao', 'Praliné', 'Coco'] },
].map((family) => ({ ...family, scenes: family.notes.map(noteScene) }));

/** Cuatro ingredientes por familia. Al cambiar, cada foto sube como una cortina, una detrás de otra. */
const ScentFamilies: React.FC = () => {
  const [{ active, previous }, setView] = useState({ active: 0, previous: 0 });
  const show = (index: number) => setView((view) => (view.active === index ? view : { active: index, previous: view.active }));

  return (
    <section aria-labelledby="familias" className="bg-aura-ink py-16 text-aura-ivory sm:py-28">
      <div className="section-shell">
        <Reveal className="mb-9 grid gap-5 sm:mb-14 md:grid-cols-[1.2fr_0.8fr] md:items-end">
          <h2 id="familias" className="font-luxury text-[clamp(2.6rem,6.4vw,6rem)] font-semibold leading-[0.92] tracking-[-0.055em] text-white">Encontrá tu familia olfativa.</h2>
          <p className="max-w-[43ch] text-sm leading-relaxed text-white/75 sm:text-base md:justify-self-end">Cada familia cuenta una intención distinta. Explorá sus notas y reconocé cuál se parece más a vos.</p>
        </Reveal>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <div role="group" aria-label="Familias olfativas" className="order-2 grid grid-cols-2 content-start gap-x-5 lg:order-1 lg:grid-cols-1">
            {FAMILIES.map((family, index) => {
              const selected = index === active;
              return (
                <button
                  key={family.name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => show(index)}
                  onMouseEnter={() => show(index)}
                  onFocus={() => show(index)}
                  className="group relative min-h-14 border-b border-white/15 py-3 text-left lg:py-5"
                >
                  <span className={`block font-luxury text-xl font-semibold leading-none tracking-[-0.035em] transition-colors duration-300 sm:text-2xl lg:text-4xl ${selected ? 'text-white' : 'text-white/60 group-hover:text-white'}`}>{family.name}</span>
                  <span aria-hidden="true" className={`absolute inset-x-0 -bottom-px h-0.5 origin-left bg-aura-gold-soft transition-transform duration-500 ${selected ? 'scale-x-100' : 'scale-x-0'}`} />
                </button>
              );
            })}
          </div>

          <div aria-live="polite" className="order-1 lg:order-2">
            <p className="mb-5 min-h-[3em] max-w-[40ch] font-luxury text-lg leading-snug text-white/85 sm:text-2xl">{FAMILIES[active].desc}</p>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
              {FAMILIES[active].scenes.map((scene, slot) => (
                <li key={slot}>
                  <div className="relative aspect-[4/5] overflow-hidden bg-aura-charcoal sm:aspect-[3/5]">
                    {FAMILIES.map((family, index) => {
                      const src = family.scenes[slot].image;
                      const on = index === active;
                      const under = index === previous;
                      const delay = { transitionDelay: on ? `${slot * 80}ms` : '0ms' };
                      const move = on ? 'transition-transform duration-[900ms] ease-[cubic-bezier(0.76,0,0.24,1)]' : '';
                      return src && (
                        <div key={family.name} aria-hidden="true" style={delay} className={`absolute inset-0 overflow-hidden ${move} ${on ? 'z-20 translate-y-0' : under ? 'z-10 translate-y-0' : 'z-0 translate-y-full'}`}>
                          <div style={delay} className={`absolute inset-0 ${move} ${on || under ? 'translate-y-0' : '-translate-y-3/4'}`}>
                            <Image src={src} alt="" fill sizes="(min-width: 1024px) 14vw, (min-width: 640px) 25vw, 50vw" loader={smartImageLoader} className="object-cover object-[50%_80%]" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-2.5 text-sm text-white/85">{scene.label}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ScentFamilies;
