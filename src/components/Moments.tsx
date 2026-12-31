import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import Film from './Film';
import Reveal from './Reveal';

// Cada toma es de un perfume real de esa colección.
const MOMENTS = [
  { film: 'unisex', title: 'Unisex', href: '/unisex', moment: 'La primera luz', alt: 'Frasco Äura UU051 sobre mármol, con el sol de la mañana entrando por una persiana', position: '50% 78%' },
  { film: 'hombres', title: 'Hombres', href: '/hombres', moment: 'Una tarde de lluvia', alt: 'Frasco Äura CC148 junto a una ventana con gotas de lluvia y un jardín detrás', position: '50% 80%' },
  { film: 'mujeres', title: 'Mujeres', href: '/mujeres', moment: 'Antes de salir', alt: 'Frasco Äura DD219 sobre una mesa de noche, con la ciudad iluminada detrás', position: '50% 78%' },
];

export default function Moments() {
  return (
    <section aria-labelledby="momentos" className="bg-aura-ink py-16 text-aura-ivory sm:py-28">
      <div className="section-shell">
        <Reveal className="mb-9 grid gap-5 sm:mb-14 md:grid-cols-[1.2fr_0.8fr] md:items-end">
          <h2 id="momentos" className="max-w-[14ch] font-luxury text-[clamp(2.6rem,6.4vw,6rem)] font-semibold leading-[0.92] tracking-[-0.055em] text-white">
            Un aroma para cada <span className="text-aura-gold-soft">momento.</span>
          </h2>
          <p className="max-w-[43ch] text-sm leading-relaxed text-white/75 sm:text-base md:justify-self-end">
            Un perfume transforma lo que no se ve: el momento de encontrarte con alguien y la estela que queda después.
          </p>
        </Reveal>
        <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 [scroll-padding-inline:1rem] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0">
          {MOMENTS.map((item, index) => (
            <Reveal key={item.film} delay={index * 90} className="w-[78%] shrink-0 snap-start sm:w-auto">
              <article className="group relative">
                <Film name={item.film} alt={item.alt} position={item.position} sizes="(min-width: 640px) 33vw, 78vw" className="relative aspect-[9/14] w-full sm:aspect-[9/15]" controlClassName="top-2 right-2" />
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-[linear-gradient(to_top,rgb(33_23_25/0.85),rgb(33_23_25/0)_42%)] px-5 pb-5 sm:px-6 sm:pb-6">
                  <p className="text-sm text-white/85">{item.moment}</p>
                  <h3 className="mt-1 flex items-center justify-between font-luxury text-3xl font-semibold tracking-[-0.04em] text-white lg:text-4xl">
                    {/* El enlace cubre toda la toma; el botón de pausa queda por encima. */}
                    <Link href={item.href} className="pointer-events-auto after:absolute after:inset-0 after:content-['']">{item.title}</Link>
                    <ArrowUpRight size={24} className="transition-transform duration-300 group-hover:-translate-y-1 group-hover:translate-x-1" aria-hidden="true" />
                  </h3>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
