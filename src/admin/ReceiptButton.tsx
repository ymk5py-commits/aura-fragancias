'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Maximize2, X } from 'lucide-react';
import type { Order } from '../types';
import { receiptDownloadUrl, receiptThumbs } from '../lib/ordersService';
import { isPdfReceipt, receiptPathOf } from '../lib/receipts';

export const receiptPath = (order: Order) => receiptPathOf(order, process.env.NEXT_PUBLIC_SUPABASE_URL);

/** Las direcciones temporales duran 1 hora: se piden de nuevo un rato antes, por si el panel queda abierto. */
const REFRESH_MS = 50 * 60_000;

/** Direcciones temporales de las imágenes de los comprobantes, por ruta. Los PDF no tienen miniatura. */
export function useReceiptThumbs(orders: Order[]): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const wanted = orders.map(receiptPath).filter((path): path is string => path !== null && !isPdfReceipt(path)).join('\n');
  useEffect(() => {
    if (!wanted) return;
    let closed = false;
    const load = () => receiptThumbs(wanted.split('\n'))
      .then((urls) => { if (!closed) setThumbs(urls); })
      .catch((e) => console.warn('[Äura] No se pudieron leer los comprobantes:', e));
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { closed = true; clearInterval(timer); };
  }, [wanted]);
  return thumbs;
}

/** Comprobante de un pedido: miniatura que se agranda en el panel, o el PDF para descargar. */
export const ReceiptButton: React.FC<{ order: Order; path: string; thumb?: string; onError: (message: string) => void }> = ({ order, path, thumb, onError }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);
  const pdf = isPdfReceipt(path);
  useEffect(() => setBroken(false), [thumb]);

  const download = async () => {
    setBusy(true);
    try {
      const extension = path.slice(path.lastIndexOf('.'));
      window.location.assign(await receiptDownloadUrl(path, `comprobante-${order.orderId}${extension}`));
    } catch {
      onError('No se pudo descargar el comprobante. Probá de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" disabled={busy} onClick={pdf ? download : () => setOpen(true)}
        aria-label={pdf ? `Descargar el comprobante en PDF de ${order.orderId}` : `Ver el comprobante de ${order.orderId}`}
        className="relative flex h-24 w-20 items-center justify-center overflow-hidden border border-zinc-200 text-zinc-500 transition-colors hover:border-aura-gold group">
        {pdf || !thumb || broken ? (
          <span className="flex flex-col items-center gap-1.5">
            {busy ? <Loader2 size={18} className="animate-spin" /> : <FileText size={18} />}
            <span className="text-[10px] font-semibold">{pdf ? 'PDF' : 'Ver'}</span>
          </span>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumb} alt="" onError={() => setBroken(true)} className="h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-aura-ink/0 transition-colors group-hover:bg-aura-ink/60">
              <Maximize2 size={16} className="text-white opacity-0 transition-opacity group-hover:opacity-100" />
            </span>
          </>
        )}
      </button>
      {open && <ReceiptViewer order={order} src={thumb} busy={busy} onDownload={download} onClose={() => setOpen(false)} />}
    </>
  );
};

/** Con <dialog> el navegador se ocupa de Escape, del foco y de tapar el resto de la página. */
const ReceiptViewer: React.FC<{ order: Order; src?: string; busy: boolean; onDownload: () => void; onClose: () => void }> = ({ order, src, busy, onDownload, onClose }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}
      aria-label={`Comprobante de ${order.orderId}`}
      className="m-auto max-h-[92dvh] w-[min(92vw,40rem)] bg-white p-0 shadow-2xl backdrop:bg-black/60">
      <div className="flex max-h-[92dvh] flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-2">
          <p className="min-w-0 truncate text-sm font-semibold text-aura-ink">{order.orderId} · {order.name}</p>
          <div className="flex shrink-0 items-center">
            <button type="button" onClick={onDownload} disabled={busy} aria-label="Descargar comprobante" className="flex h-11 w-11 items-center justify-center text-zinc-600 hover:text-aura-ink disabled:opacity-50">
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
            </button>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Cerrar" className="flex h-11 w-11 items-center justify-center text-zinc-600 hover:text-aura-ink"><X size={20} /></button>
          </div>
        </header>
        <div className="overflow-auto bg-zinc-50 p-3">
          {!src || failed
            ? <p role="status" className="px-4 py-16 text-center text-sm text-zinc-600">No se pudo mostrar la imagen. Cerrá y volvé a abrirla, o descargala.</p>
            /* eslint-disable-next-line @next/next/no-img-element */
            : <img src={src} alt={`Comprobante de transferencia de ${order.name}`} onError={() => setFailed(true)} className="mx-auto h-auto max-w-full" />}
        </div>
      </div>
    </dialog>
  );
};
