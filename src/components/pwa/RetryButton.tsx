'use client';

export default function RetryButton() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="inline-flex min-h-12 items-center justify-center bg-aura-wine px-6 text-[11px] font-bold uppercase tracking-[0.18em] text-aura-ivory transition-colors hover:bg-aura-cognac focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-aura-wine"
    >
      Volver a intentar
    </button>
  );
}
