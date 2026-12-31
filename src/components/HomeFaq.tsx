import Link from 'next/link';
import { safeJsonLd } from '../lib/jsonLd';

const FAQS = [
  {
    q: '¿Qué es un Extrait de Parfum con 30% de concentración?',
    a: 'Es el formato más concentrado de la perfumería: el 30% del contenido es esencia pura (un eau de toilette suele tener 5-15%). Por eso los perfumes Äura logran una fijación de 8 a 12 horas y una estela notable con pocas pulverizaciones.',
  },
  {
    q: '¿Qué significa que un perfume sea una "inspiración olfativa"?',
    a: 'Es una formulación propia de Äura que captura el perfil aromático de una fragancia icónica. No son copias ni falsificaciones: las marcas mencionadas en el catálogo se usan únicamente como referencia olfativa para que identifiques el estilo que buscás.',
  },
  {
    q: '¿Cuánto dura el perfume en la piel?',
    a: 'Entre 8 y 12 horas según la variante, la piel y el clima. Cada frasco pasa por 21 días de macerado y reposo antes del envío, lo que potencia la fijación y la estela.',
  },
  {
    q: '¿Cuánto cuesta el envío y cuándo es gratis?',
    a: 'El envío es gratis en compras desde Gs. 300.000. Para compras menores, el delivery se cotiza individualmente según tu dirección y coordinamos el importe antes de confirmar el pedido. Entregas habituales en 24-48 horas hábiles en Asunción y Gran Asunción, y de 2 a 5 días hábiles al interior según la transportadora.',
  },
  {
    q: '¿Cómo compro y cuáles son los medios de pago?',
    a: 'Elegís tus perfumes en la web, los agregás al carrito y confirmás el pedido por WhatsApp, donde te asesoramos en el momento. Aceptamos transferencia bancaria y pago QR.',
  },
  {
    q: '¿Puedo revender perfumes Äura?',
    a: 'Sí. Tenemos un programa de ventas mayoristas con escalas desde 10 unidades y un margen de ganancia sugerido superior al 100%. Pedí la lista mayorista por WhatsApp.',
  },
];

const faqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQS.map((f) => ({
    '@type': 'Question',
    name: f.q,
    acceptedAnswer: { '@type': 'Answer', text: f.a },
  })),
};

/** FAQ de la home: server-rendered, citable por buscadores y motores de IA. */
export default function HomeFaq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="py-20 sm:py-28 bg-aura-ivory scroll-mt-24">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />
      <div className="section-shell grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <h2 id="faq-title" className="max-w-[9ch] font-luxury text-[clamp(2.4rem,5vw,4.6rem)] font-semibold leading-[0.94] tracking-[-0.055em] text-aura-ink">Preguntas frecuentes</h2>
        <div>
        <div className="divide-y divide-aura-ink/15 border-y border-aura-ink/15">
          {FAQS.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="flex items-center justify-between cursor-pointer list-none text-left">
                <h3 className="text-base sm:text-lg font-semibold text-zinc-900 pr-6">{f.q}</h3>
                <span className="text-aura-cognac text-2xl leading-none transition-transform duration-300 group-open:rotate-45 shrink-0">+</span>
              </summary>
              <p className="mt-3 max-w-[68ch] text-[15px] leading-relaxed text-aura-ink/75">{f.a}</p>
            </details>
          ))}
        </div>

        <p className="mt-7 text-sm text-aura-ink/70">
          Más detalles en{' '}
          <Link href="/envios-y-devoluciones" className="font-semibold text-aura-cognac underline underline-offset-4">Envíos y Devoluciones</Link>
          {' '}·{' '}
          <Link href="/sobre-inspiraciones" className="font-semibold text-aura-cognac underline underline-offset-4">Sobre las Inspiraciones</Link>
          {' '}·{' '}
          <Link href="/mayoristas" className="font-semibold text-aura-cognac underline underline-offset-4">Mayoristas</Link>
        </p>
        </div>
      </div>
    </section>
  );
}
