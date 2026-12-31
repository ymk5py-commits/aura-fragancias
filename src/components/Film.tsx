'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Pause, Play } from 'lucide-react';
import smartImageLoader from '../lib/imageLoader';

interface FilmProps {
  /** Nombre en /public/films, sin extensión: <name>.jpg es la foto fija y <name>.mp4 el video. */
  name: string;
  alt: string;
  sizes: string;
  priority?: boolean;
  /** Encuadre dentro del marco (object-position). */
  position?: string;
  className?: string;
  /** Dónde va el botón de pausa. */
  controlClassName?: string;
}

/**
 * Toma en video de un frasco. La foto fija se ve desde el primer momento; el video se descarga recién cuando
 * entra en pantalla, y nunca si la persona pidió menos movimiento o ahorro de datos. Siempre se puede pausar.
 */
export default function Film({ name, alt, sizes, priority = false, position = '50% 50%', className = '', controlClassName = 'bottom-3 right-3' }: FilmProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [allowed, setAllowed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const sync = () => setAllowed(!reduced.matches && !saveData);
    sync();
    reduced.addEventListener('change', sync);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(el);
    return () => {
      reduced.removeEventListener('change', sync);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    // Si el navegador impide la reproducción (iPhone en bajo consumo), queda la foto fija y el botón pasa a «Reproducir».
    if (allowed && visible && !paused) void el.play().catch((error: unknown) => { if (error instanceof DOMException && error.name === 'NotAllowedError') setPaused(true); });
    else el.pause();
  }, [allowed, visible, paused]);

  return (
    <div className={`overflow-hidden bg-aura-sand ${className}`}>
      <Image src={`/films/${name}.jpg`} alt={alt} fill priority={priority} fetchPriority={priority ? 'high' : undefined} sizes={sizes} loader={smartImageLoader} className="object-cover" style={{ objectPosition: position }} />
      <video
        ref={video}
        src={`/films/${name}.mp4`}
        preload="none"
        loop
        muted
        playsInline
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => setReady(true)}
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${ready && allowed ? 'opacity-100' : 'opacity-0'}`}
        style={{ objectPosition: position }}
      />
      {allowed && (
        <button
          type="button"
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); setPaused((value) => !value); }}
          aria-label={paused ? 'Reproducir el video' : 'Pausar el video'}
          className={`absolute z-20 grid size-11 place-items-center text-white/85 transition-colors hover:text-white ${controlClassName}`}
        >
          <span className="grid size-8 place-items-center rounded-full bg-aura-ink/45">{paused ? <Play size={13} fill="currentColor" /> : <Pause size={13} fill="currentColor" />}</span>
        </button>
      )}
    </div>
  );
}
