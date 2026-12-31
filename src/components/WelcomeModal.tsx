'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { X } from 'lucide-react';
import smartImageLoader from '../lib/imageLoader';
import { useSettings } from '../context/SettingsContext';

interface WelcomeModalProps {
  onAccept: (code: string) => void;
  onReject: () => void;
}

const WelcomeModal: React.FC<WelcomeModalProps> = ({ onAccept, onReject }) => {
  const { settings } = useSettings();
  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 400);
    return () => clearTimeout(timer);
  }, []);

  // El foco entra al aviso y vuelve a donde estaba cuando se cierra.
  useEffect(() => {
    if (!isVisible) return;
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, [isVisible]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.stopPropagation(); handleClose(onReject); return; }
    if (event.key !== 'Tab') return;
    const buttons = dialog.current?.querySelectorAll('button');
    if (!buttons?.length) return;
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey ? document.activeElement === first || document.activeElement === dialog.current : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  const handleClose = (callback: () => void) => {
    setIsClosing(true);
    setTimeout(callback, 500);
  };

  if (!isVisible) return null;

  return (
    <div data-bienvenida className={`fixed inset-0 z-[300] flex items-end justify-center p-4 transition-opacity duration-500 sm:items-center ${isClosing ? 'opacity-0' : 'opacity-100'}`}>
      <div className="absolute inset-0 bg-aura-ink/70" onClick={() => handleClose(onReject)}></div>

      <div ref={dialog} tabIndex={-1} onKeyDown={onKeyDown} role="dialog" aria-modal="true" aria-labelledby="bienvenida-titulo" className={`relative grid outline-none w-full max-w-md overflow-hidden bg-aura-ivory transition-transform duration-500 sm:max-w-3xl sm:grid-cols-2 ${isClosing ? 'translate-y-6' : 'translate-y-0'}`}>
        <button onClick={() => handleClose(onReject)} aria-label="Cerrar" className="absolute right-2 top-2 z-10 grid size-11 place-items-center text-aura-ink/70 transition-colors hover:text-aura-ink">
          <X size={20} />
        </button>
        <div className="relative h-40 bg-aura-sand sm:h-auto">
          <Image src="/films/unisex.jpg" alt="" fill sizes="(min-width: 640px) 384px, 100vw" loader={smartImageLoader} className="object-cover object-[50%_82%]" />
        </div>
        <div className="p-6 sm:p-9">
          <h2 id="bienvenida-titulo" className="max-w-[12ch] font-luxury text-3xl font-semibold leading-[0.98] tracking-[-0.045em] text-aura-wine sm:text-4xl">
            {settings.welcomePercent}% menos en tu primera compra
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-aura-ink/75">Usá este código al pagar, o aplicalo ahora:</p>
          <p className="mt-3 border-y border-aura-ink/15 py-3 font-luxury text-xl font-semibold tracking-[0.04em] text-aura-ink">{settings.welcomeCode}</p>
          <button onClick={() => handleClose(() => onAccept(settings.welcomeCode))} className="mt-6 min-h-12 w-full bg-aura-wine px-5 text-sm font-semibold text-white transition-colors hover:bg-aura-ink">
            Aplicar mi descuento
          </button>
          <button onClick={() => handleClose(onReject)} className="mt-1 min-h-11 w-full text-sm text-aura-ink/70 transition-colors hover:text-aura-ink">
            Ahora no
          </button>
          <p className="mt-2 text-xs text-aura-ink/70">Válido en perfumes. No aplica a Gift Cards.</p>
        </div>
      </div>
    </div>
  );
};

export default WelcomeModal;
