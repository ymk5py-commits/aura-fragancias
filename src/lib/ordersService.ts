import { RECEIPTS_BUCKET, RECEIPT_ORDER_HEADER } from './receipts';
import { getSupabase, isSupabaseConfigured, newRowId, toError, watch } from './supabase';
import { orderFromRow, orderToRow, type Row } from './supabaseMap';
import { Order, OrderStatus } from '../types';

/** Genera un código de pedido legible: AURA-XXXXXX */
export function newOrderId(): string {
  return `AURA-${Date.now().toString(36).toUpperCase()}`;
}

/** Un celular con mala señal puede tardar en mandar 5 MB; más que esto, mejor por WhatsApp. */
const RECEIPT_TIMEOUT_MS = 90_000;

/** Manda el comprobante de un pedido ya guardado. El servidor lo revisa; si no pasa, el error dice por qué. */
export async function uploadReceipt(file: File, orderRowId: string): Promise<void> {
  const res = await fetch('/api/receipt', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream', [RECEIPT_ORDER_HEADER]: orderRowId },
    body: file,
    signal: AbortSignal.timeout(RECEIPT_TIMEOUT_MS),
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new ReceiptRejected(body?.error || 'No se pudo subir el comprobante.', res.status);
}

/** El servidor contestó que no: el mensaje está escrito para el cliente. */
export class ReceiptRejected extends Error {
  readonly code: string;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ReceiptRejected';
    this.code = `HTTP ${status}`;
  }
}

/** Direcciones temporales (1 hora) para las miniaturas del panel. Solo las obtiene una administradora. */
export async function receiptThumbs(paths: string[]): Promise<Record<string, string>> {
  const sb = await getSupabase();
  const { data, error } = await sb.storage.from(RECEIPTS_BUCKET).createSignedUrls(paths, 3600);
  if (error) throw toError(error, 'No se pudieron leer los comprobantes');
  return Object.fromEntries(data.flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])));
}

/** Dirección de 1 minuto que baja el comprobante como archivo, sin abrirlo en el navegador. */
export async function receiptDownloadUrl(path: string, fileName: string): Promise<string> {
  const sb = await getSupabase();
  const { data, error } = await sb.storage.from(RECEIPTS_BUCKET).createSignedUrl(path, 60, { download: fileName });
  if (error) throw toError(error, 'No se pudo abrir el comprobante');
  return data.signedUrl;
}

/** Guarda el pedido. Devuelve el id de la fila (lo genera el navegador: el visitante no puede leer pedidos). */
export async function saveOrder(order: Order): Promise<string> {
  const sb = await getSupabase();
  const id = newRowId();
  const { error } = await sb.from('orders').insert({ id, ...orderToRow(order) });
  if (error) throw toError(error);
  return id;
}

/** Escucha los pedidos en tiempo real (solo /admin). */
export async function subscribeOrders(cb: (orders: Order[]) => void): Promise<() => void> {
  if (!isSupabaseConfigured) return () => {};
  return watch<Row[]>(
    ['orders'],
    (sb) => sb.from('orders').select('*').order('created_at', { ascending: false }).limit(200),
    (rows) => cb(rows.map(orderFromRow)),
    (err) => {
      console.warn('[Äura] No se pudieron leer los pedidos:', err);
      cb([]);
    },
  );
}

export async function setOrderStatus(id: string, status: OrderStatus): Promise<void> {
  const sb = await getSupabase();
  const { error } = await sb.from('orders').update({ status }).eq('id', id);
  if (error) throw toError(error);
}

/** Actualiza campos sueltos de un pedido (solo /admin). */
export async function updateOrderFields(id: string, fields: Partial<Order>): Promise<void> {
  const sb = await getSupabase();
  const { error } = await sb.from('orders').update(orderToRow(fields)).eq('id', id);
  if (error) throw toError(error);
}
