'use client';

import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * «Instalar app»: en Android y Chrome usa el aviso del navegador; en iPhone explica los dos toques de Safari
 * (iOS no permite instalar desde un botón). No aparece si ya se abrió como app instalada.
 */
export default function InstallAppButton({ className = '', label = 'Instalar app' }: { className?: string; label?: string }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;
    setIos(isIos());
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPromptEvent); };
    const onInstalled = () => { setPrompt(null); setIos(false); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  if (!prompt && !ios) return null;

  const install = async () => {
    if (!prompt) { setHelp(true); return; }
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') setPrompt(null);
  };

  return (
    <>
      <button type="button" onClick={install} className={className} aria-label={label}>
        <Download size={14} aria-hidden="true" /> <span className="hidden sm:inline">{label}</span>
      </button>
      {help && (
        <div className="fixed inset-0 z-[1200] flex items-end justify-center bg-black/55 sm:items-center" role="dialog" aria-modal="true" aria-label="Cómo instalar la app" onClick={() => setHelp(false)}>
          <div className="w-full max-w-sm rounded-t-2xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-zinc-800 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Instalar en el iPhone</h2>
              <button type="button" aria-label="Cerrar" onClick={() => setHelp(false)} className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-zinc-100"><X size={18} /></button>
            </div>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
              <li>Abrí esta página en <strong>Safari</strong>.</li>
              <li>Tocá <strong>Compartir</strong> (el cuadrado con la flecha hacia arriba).</li>
              <li>Elegí <strong>Agregar a inicio</strong> y confirmá.</li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
}
