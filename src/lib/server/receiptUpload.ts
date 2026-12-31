// Guarda el comprobante de un pedido en la carpeta privada y anota la ruta en el pedido.
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { RECEIPTS_BUCKET } from '../receipts';
import { ReceiptError, cleanReceipt, readReceiptBody, type CleanReceipt } from './receiptFile';

/** Tiempo para adjuntar el comprobante después de guardar el pedido. El checkout lo manda enseguida. */
const WINDOW_MINUTES = 30;

export interface ReceiptStore {
  put(path: string, file: CleanReceipt): Promise<void>;
  remove(path: string): Promise<void>;
}

/** Almacén de Supabase con la clave de servicio, que nunca sale del servidor. */
export function supabaseStore(env: Record<string, string | undefined> = process.env): ReceiptStore {
  const base = (env.SUPABASE_INTERNAL_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const call = async (path: string, init: RequestInit) => {
    if (!base || !key) throw new Error('El almacén de comprobantes no está configurado.');
    const res = await fetch(`${base}/storage/v1/object/${RECEIPTS_BUCKET}/${path}`, {
      ...init,
      headers: { ...init.headers, apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`El almacén respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
  return {
    put: (path, file) => call(path, {
      method: 'POST',
      headers: { 'Content-Type': file.contentType, 'Cache-Control': 'private, no-store', 'x-upsert': 'false' },
      body: new Uint8Array(file.bytes),
    }),
    remove: (path) => call(path, { method: 'DELETE' }),
  };
}

type Db = Pick<Pool, 'query'>;
const WAITING = `id = $1 and receipt_path is null and receipt_url is null and status = 'pendiente'
  and created_at > now() - interval '${WINDOW_MINUTES} minutes'`;

/**
 * El pedido se identifica por su id de fila (128 bits al azar): solo lo conoce el navegador que lo creó.
 * Se comprueba antes de leer el archivo, para no recibir nada de quien no tiene un pedido.
 */
export async function requireWaitingOrder(orderRowId: string, db: Db): Promise<void> {
  if (!/^[a-f0-9]{32}$/.test(orderRowId)) throw new ReceiptError('Pedido inválido.', 400);
  const found = await db.query(`select 1 from public.orders where ${WAITING}`, [orderRowId]);
  if (!found.rows.length) throw new ReceiptError('Ese pedido no espera un comprobante.', 404);
}

/** Revisa el archivo, lo guarda y lo anota en el pedido, solo si nadie se adelantó: un comprobante por pedido. */
export async function attachReceipt(request: Request, orderRowId: string, db: Db, store: ReceiptStore): Promise<void> {
  const file = await cleanReceipt(await readReceiptBody(request));
  const path = `${orderRowId}/${randomUUID()}.${file.ext}`;
  await store.put(path, file);
  try {
    const saved = await db.query(`update public.orders set receipt_path = $2 where ${WAITING} returning id`, [orderRowId, path]);
    if (!saved.rows.length) throw new ReceiptError('Ese pedido ya tiene su comprobante.', 409);
  } catch (error) {
    // Sin pedido que lo nombre, el archivo no sirve: se borra para que no quede suelto.
    await store.remove(path).catch((e) => console.error('[receipt] quedó un archivo suelto:', path, e));
    throw error;
  }
}
