'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isNewVersion } from '../lib/panelVersion';

const EVERY = 60_000;

/**
 * Avisa cuando el panel quedó abierto con una versión anterior. Pregunta al volver a la pantalla, como mucho una vez por minuto.
 * No recarga solo: podría haber una venta a medio cargar. La app instalada en el iPhone no tiene botón de recargar, por eso va uno acá.
 */
export default function NewVersionNotice({ version }: { version: string }) {
  const [outdated, setOutdated] = useState(false);
  useEffect(() => {
    if (!version) return;
    let last = 0;
    let alive = true;
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < EVERY) return;
      last = Date.now();
      try {
        const response = await fetch('/api/panel-version', { cache: 'no-store' });
        if (response.ok && isNewVersion(version, (await response.json()).version) && alive) setOutdated(true);
      } catch { /* sin conexión: se vuelve a preguntar la próxima vez */ }
    };
    void check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => { alive = false; document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, [version]);

  if (!outdated) return null;
  return <div role="status" className="border-b border-zinc-200 bg-white">
    <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <p className="text-sm text-zinc-700"><strong className="font-semibold text-aura-ink">Hay una versión nueva del panel.</strong> Si estás cargando algo, guardalo antes de actualizar.</p>
      <button type="button" onClick={() => window.location.reload()} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-aura-ink px-4 text-xs font-semibold text-white hover:bg-black">
        <RefreshCw size={15} aria-hidden="true" />Actualizar
      </button>
    </div>
  </div>;
}
