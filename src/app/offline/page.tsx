import type { Metadata } from 'next';
import RetryButton from '../../components/pwa/RetryButton';

export const metadata: Metadata = {
  title: 'Sin conexión | Äura Fragancias',
  robots: { index: false, follow: false },
};

// Página que muestra el service worker cuando no hay internet. Tiene que poder verse sola, sin datos de la red.
export default function OfflinePage() {
  return (
    <main className="min-h-dvh flex items-center justify-center bg-aura-ivory px-6 py-16 pb-[max(4rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-sm text-center">
        <img src="/icons/icon-192.png" alt="" width={72} height={72} className="mx-auto mb-8 rounded-2xl" />
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-aura-ink">Sin conexión</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-aura-ink/70">
          No pudimos cargar esta página. Revisá tu conexión y volvé a intentar: tu carrito queda guardado en este teléfono.
        </p>
        <div className="mt-8 flex flex-col gap-3">
          <RetryButton />
          <a href="/" className="inline-flex min-h-12 items-center justify-center border border-aura-ink/15 px-6 text-[11px] font-bold uppercase tracking-[0.18em] text-aura-ink transition-colors hover:bg-aura-sand">
            Ir al inicio
          </a>
        </div>
      </div>
    </main>
  );
}
