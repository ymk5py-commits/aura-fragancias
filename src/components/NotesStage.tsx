'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Pause, Play } from 'lucide-react';
import smartImageLoader from '../lib/imageLoader';
import type { NoteScene } from '../lib/noteScenes';

gsap.registerPlugin(useGSAP);

interface NotesStageProps {
  name: string;
  scenes: NoteScene[];
  /** Foto del perfume: la última escena, cuando las notas se juntan en el frasco. */
  bottle: string;
}

const HOLD = 3.4; // segundos que queda cada nota
const FINAL_HOLD = 4.6;

/** Letra tan grande como entre: manda la palabra más larga del nombre. */
const titleSize = (label: string) => {
  const longest = Math.max(...label.split(' ').map((word) => word.length));
  return `${Math.min(17, 150 / longest).toFixed(1)}cqw`;
};

/**
 * Las notas del perfume, una por una: entra la foto del ingrediente, su nombre sube letra por letra y piezas del mismo
 * ingrediente cruzan desenfocadas en primer plano; al final todas van al frasco. Solo se animan transform y opacity.
 * Se detiene fuera de pantalla, con el botón de pausa o al elegir una nota. Con movimiento reducido no hay animación
 * y las notas se recorren con la lista.
 */
export default function NotesStage({ name, scenes, bottle }: NotesStageProps) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const shown = useRef(0);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const count = scenes.length + 1;
  const [active, setActive] = useState(0);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  const [seen, setSeen] = useState(false); // la primera entrada espera a que se vea
  const [paused, setPaused] = useState(false); // no pasa sola a la nota siguiente
  const [frozen, setFrozen] = useState(false); // además, la imagen queda quieta (botón «Pausar»)
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setMotion(!reduced.matches);
    sync();
    reduced.addEventListener('change', sync);
    // Las demás fotos se piden recién cuando la escena está por aparecer.
    const early = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setNear(true); early.disconnect(); } }, { rootMargin: '500px' });
    const onScreen = new IntersectionObserver(([entry]) => { setVisible(entry.isIntersecting); if (entry.isIntersecting) setSeen(true); }, { threshold: 0.35 });
    early.observe(el);
    onScreen.observe(el);
    return () => { reduced.removeEventListener('change', sync); early.disconnect(); onScreen.disconnect(); };
  }, []);

  const running = motion && visible && !paused;
  const next = useCallback(() => setActive((index) => (index + 1) % count), [count]);

  // Cambio de escena.
  useGSAP(() => {
    const from = shown.current;
    shown.current = active;
    const layers = gsap.utils.toArray<HTMLElement>('[data-layer]', stage.current);
    const layer = layers[active];
    if (!layer) return;
    const photo = layer.querySelector('[data-photo]');
    const letters = layer.querySelectorAll('[data-letter]');
    // Si se elige otra nota a mitad de un cambio, el anterior se corta: su final ocultaría la capa que vuelve a estar activa.
    timelineRef.current?.kill();
    timelineRef.current = null;
    layers.forEach((el, index) => { if (index !== active) gsap.set([el, el.querySelector('[data-photo]')], { yPercent: 0 }); });
    layers.forEach((el, index) => gsap.set(el, { zIndex: index === active ? 2 : index === from ? 1 : 0, autoAlpha: index === active || index === from ? 1 : 0 }));
    if (!motion) {
      gsap.set([layer, photo, ...letters], { clearProps: 'transform' });
      layers.forEach((el, index) => gsap.set(el, { autoAlpha: index === active ? 1 : 0 }));
      return;
    }
    if (!seen) {
      if (letters.length) gsap.set(letters, { yPercent: 115 });
      layer.querySelectorAll('[data-piece]').forEach((piece) => gsap.set(piece, { yPercent: 260 }));
      return;
    }
    const timeline = gsap.timeline();
    timelineRef.current = timeline;
    if (from !== active) {
      // La foto nueva sube como una cortina: el marco y la imagen se mueven en sentidos opuestos.
      timeline.fromTo(layer, { yPercent: 100 }, { yPercent: 0, duration: 1.05, ease: 'power4.inOut' }, 0)
        .fromTo(photo, { yPercent: -72, scale: 1.18 }, { yPercent: 0, scale: 1.02, duration: 1.05, ease: 'power4.inOut' }, 0)
        .to(layers[from].querySelector('[data-photo]'), { yPercent: -14, duration: 1.05, ease: 'power4.inOut' }, 0)
        .set(layers[from], { autoAlpha: 0 })
        .set(layers[from].querySelector('[data-photo]'), { yPercent: 0 });
    }
    timeline.to(photo, { scale: 1.1, duration: HOLD + 1.6, ease: 'none' }, from !== active ? 1.05 : 0);
    if (letters.length) timeline.fromTo(letters, { yPercent: 115 }, { yPercent: 0, duration: 0.85, ease: 'power4.out', stagger: 0.028 }, from !== active ? 0.55 : 0.1);

    // Primer plano: piezas del ingrediente que cruzan; en la última escena, todas entran al frasco.
    const pieces = layer.querySelectorAll('[data-piece]');
    pieces.forEach((piece, index) => {
      if (piece.hasAttribute('data-merge')) {
        const side = index % 2 ? 1 : -1;
        timeline.fromTo(piece, { xPercent: side * 190, yPercent: -60 + index * 45, rotation: side * 50, scale: 1, autoAlpha: 0 }, { xPercent: 0, yPercent: 0, rotation: side * -20, scale: 0.12, duration: 1.7, ease: 'power3.in' }, 0.45 + index * 0.16)
          .to(piece, { autoAlpha: 1, duration: 0.35, ease: 'none' }, 0.45 + index * 0.16)
          .to(piece, { autoAlpha: 0, duration: 0.3, ease: 'none' }, 1.85 + index * 0.16);
      } else {
        const start = (from !== active ? 0.25 : 0.4) + index * 0.22;
        timeline.fromTo(piece, { yPercent: 260, rotation: index % 2 ? 40 : -50 }, { yPercent: 0, rotation: 0, duration: 1.5, ease: 'power3.out' }, start)
          .to(piece, { yPercent: index % 2 ? -22 : -34, rotation: index % 2 ? -10 : 14, duration: HOLD + 1, ease: 'sine.inOut' }, start + 1.5);
      }
    });
  }, { scope: root, dependencies: [active, motion, near, seen] });

  // «Pausar» y salir de pantalla detienen también la imagen. Elegir una nota sí muestra su entrada.
  useEffect(() => { timelineRef.current?.paused(frozen || !visible); }, [frozen, visible]);

  // Tiempo de cada escena: la línea de la nota se llena y pasa a la siguiente.
  useGSAP(() => {
    const line = root.current?.querySelector('[data-line="true"]');
    if (!line) return;
    if (!running) { gsap.set(line, { scaleX: 1 }); return; }
    gsap.fromTo(line, { scaleX: 0 }, { scaleX: 1, duration: active === count - 1 ? FINAL_HOLD : HOLD, delay: 0.9, ease: 'none', onComplete: next });
  }, { scope: root, dependencies: [active, running, next, count], revertOnUpdate: true });

  const choose = (index: number) => { setPaused(true); setFrozen(false); setActive(index); };
  const togglePause = () => { setPaused(!paused); setFrozen(!paused); };
  const labels = [...scenes.map((scene) => scene.label), name];
  const pieces = scenes.filter((scene) => scene.piece).slice(0, 4);

  return (
    <div ref={root} className="grid gap-7 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14 xl:gap-20">
      <div ref={stage} aria-hidden="true" className="relative aspect-square w-full overflow-hidden bg-aura-sand [container-type:inline-size] sm:aspect-[5/4] lg:aspect-[8/9] lg:max-h-[46rem]">
        {labels.map((label, index) => {
          const scene = scenes[index];
          const image = scene ? scene.image : bottle;
          if (index > 0 && !near) return null;
          return (
            <div key={label + index} data-layer className={`absolute inset-0 overflow-hidden bg-aura-sand ${index ? 'invisible' : ''}`}>
              <div data-photo className="absolute inset-0">
                {image && <Image src={image} alt="" fill sizes="(min-width: 1024px) 56vw, 100vw" loader={smartImageLoader} className={`object-cover ${scene ? 'object-[50%_82%]' : 'object-[50%_62%]'}`} />}
              </div>
              {scene && (
                <p className="absolute inset-x-[6%] top-[6%] font-luxury font-semibold leading-[0.95] tracking-[-0.055em] text-aura-wine" style={{ fontSize: titleSize(label) }}>
                  {label.split(' ').map((word, w) => (
                    <span key={w} className="-mb-[0.12em] mr-[0.22em] inline-block overflow-hidden pb-[0.12em] pt-[0.16em] align-top">
                      {Array.from(word).map((letter, l) => <span key={l} data-letter className="inline-block will-change-transform">{letter}</span>)}
                    </span>
                  ))}
                </p>
              )}
              {motion && near && scene?.piece && (
                <>
                  <img data-piece src={smartImageLoader({ src: scene.piece, width: 384 })} alt="" className="absolute -left-[14%] bottom-[-7%] w-[46%] blur-[7px] will-change-transform" />
                  <img data-piece src={smartImageLoader({ src: scene.piece, width: 384 })} alt="" className="absolute -right-[10%] top-[34%] w-[27%] blur-[4px] will-change-transform" />
                </>
              )}
              {motion && near && !scene && pieces.map((item, p) => (
                <img key={item.label} data-piece data-merge src={smartImageLoader({ src: item.piece!, width: 384 })} alt="" className="absolute left-[37%] top-[46%] w-[26%] opacity-0 will-change-transform" style={{ zIndex: p }} />
              ))}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col justify-center">
        <ol>
          {labels.map((label, index) => {
            const current = index === active;
            return (
              <li key={label + index}>
                <button type="button" onClick={() => choose(index)} aria-current={current ? 'true' : undefined} className="group relative flex min-h-12 w-full items-center gap-4 py-2.5 text-left lg:min-h-16">
                  <span className={`font-luxury text-xl font-semibold leading-tight tracking-[-0.035em] transition-[color,transform] duration-500 sm:text-2xl lg:text-[1.75rem] ${current ? 'translate-x-1 text-aura-wine' : 'text-aura-ink/60 group-hover:text-aura-ink'}`}>
                    {index === count - 1 && <span className="mr-2 font-sans text-sm font-normal tracking-normal text-aura-ink/70">Todas juntas:</span>}
                    {label}
                  </span>
                  <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-px bg-aura-ink/12" />
                  {current && <span aria-hidden="true" data-line="true" className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-aura-wine" />}
                </button>
              </li>
            );
          })}
        </ol>
        {motion && (
          <button type="button" onClick={togglePause} className="mt-4 inline-flex min-h-11 items-center gap-2 self-start text-sm text-aura-ink/70 transition-colors hover:text-aura-ink">
            {paused ? <><Play size={14} fill="currentColor" /> Ver las notas en movimiento</> : <><Pause size={14} fill="currentColor" /> Pausar</>}
          </button>
        )}
      </div>
    </div>
  );
}
