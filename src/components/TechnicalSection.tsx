import React from 'react';
import CatalogImage from './CatalogImage';
import Reveal from './Reveal';

const stages = [
  { image: '/notas-v1/tecnica-esencia.jpg', alt: 'Gota de esencia dorada en la punta de una pipeta de vidrio', value: '30 % de esencia', text: 'Formulamos cada fragancia como Extrait de Parfum, por encima del rango habitual de un Eau de Parfum.' },
  { image: '/notas-v1/tecnica-reposo.jpg', alt: 'Frasco de vidrio con perfume en reposo sobre un estante, con luz de ventana', value: '21 días de reposo', text: 'Cada lote macera para integrar salida, corazón y fondo antes de llegar a vos.' },
  { image: '/notas-v1/tecnica-piel.jpg', alt: 'Bruma de perfume suspendida en el aire, a contraluz', value: '8 a 12 horas en la piel', text: 'La proyección aparece desde el primer spray y la base permanece cerca durante el día.' },
];

const TechnicalSection: React.FC = () => (
  <section id="tecnica" className="bg-aura-ivory py-16 sm:py-28">
    <div className="section-shell">
      <Reveal className="mb-9 grid gap-5 sm:mb-14 md:grid-cols-[1.2fr_0.8fr] md:items-end">
        <h2 className="max-w-[13ch] font-luxury text-[clamp(2.6rem,6.4vw,6rem)] font-semibold leading-[0.92] tracking-[-0.055em] text-aura-ink">
          Más esencia. Más presencia. <span className="text-aura-cognac">Más vos.</span>
        </h2>
        <p className="max-w-[46ch] text-sm leading-relaxed text-aura-ink/75 sm:text-base md:justify-self-end">
          La alta concentración no busca gritar: busca permanecer y revelar nuevas notas con el paso de las horas.
        </p>
      </Reveal>

      <div className="grid gap-9 md:grid-cols-3 md:gap-4">
        {stages.map((stage, index) => (
          <Reveal key={stage.value} delay={index * 90}>
            <article>
              <div className="relative aspect-[4/3] overflow-hidden bg-aura-sand md:aspect-[4/5]">
                <CatalogImage src={stage.image} alt={stage.alt} fill sizes="(min-width: 768px) 33vw, 100vw" className="object-cover object-[50%_60%]" />
              </div>
              <h3 className="mt-5 font-luxury text-2xl font-semibold tracking-[-0.035em] text-aura-ink lg:text-3xl">{stage.value}</h3>
              <p className="mt-2 max-w-[40ch] text-sm leading-relaxed text-aura-ink/75">{stage.text}</p>
            </article>
          </Reveal>
        ))}
      </div>

      <p className="mt-9 max-w-2xl text-sm leading-relaxed text-aura-ink/70">
        La duración puede variar según el pH de la piel, la aplicación y las condiciones climáticas.
      </p>
    </div>
  </section>
);

export default TechnicalSection;
