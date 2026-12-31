/* ============================================================
   POST /api/receipt
   Comprobante de transferencia de un pedido recién guardado. El cuerpo es el archivo
   tal cual y la cabecera x-aura-order, el id de fila del pedido. El servidor revisa el
   contenido y lo guarda en una carpeta privada: solo lo ve una administradora en el panel.
   ============================================================ */

import { RECEIPT_ORDER_HEADER } from '../../../lib/receipts';
import { SITE } from '../../../lib/site';
import { allowedOrigins, clientIp, requestOriginAllowed } from '../../../lib/server/capiEvent';
import { getPool } from '../../../lib/server/db';
import { createRateLimiter } from '../../../lib/server/rateLimit';
import { ReceiptError } from '../../../lib/server/receiptFile';
import { attachReceipt, requireWaitingOrder, supabaseStore } from '../../../lib/server/receiptUpload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ORIGINS = allowedOrigins(SITE, process.env);
const perVisitor = createRateLimiter({ windowMs: 10 * 60_000, max: 8 });
/** Tope de toda la tienda: aunque alguien use muchas conexiones, no puede llenar el disco. */
const everyone = createRateLimiter({ windowMs: 60 * 60_000, max: 60 });
/** Cada archivo ocupa memoria mientras se revisa. */
const MAX_AT_ONCE = 6;
let working = 0;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const busy = (retryAfter: number) => json({ error: 'Hay muchos envíos en este momento.' }, 429, { 'Retry-After': String(retryAfter) });

export async function POST(request: Request) {
  if (!requestOriginAllowed(request.headers.get('origin'), request.headers.get('sec-fetch-site'), ORIGINS)) return json({ error: 'No permitido.' }, 403);
  const visitor = perVisitor.hit(clientIp(request.headers));
  if (!visitor.ok) return busy(visitor.retryAfter);

  try {
    const orderRowId = request.headers.get(RECEIPT_ORDER_HEADER) ?? '';
    await requireWaitingOrder(orderRowId, getPool());
    // Estos dos topes son de toda la tienda: se cuentan recién acá para que no los gaste quien no tiene un pedido.
    if (working >= MAX_AT_ONCE) return busy(10);
    const total = everyone.hit('todos');
    if (!total.ok) return busy(total.retryAfter);
    working++;
    try {
      await attachReceipt(request, orderRowId, getPool(), supabaseStore());
    } finally {
      working--;
    }
    return json({ ok: true });
  } catch (error) {
    if (error instanceof ReceiptError) return json({ error: error.message }, error.status);
    console.error('[api/receipt]', error);
    return json({ error: 'No se pudo guardar el comprobante.' }, 503);
  }
}
