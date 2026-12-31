/* ============================================================
   POST /api/stock
   El checkout pregunta si alcanza el stock antes de mostrar los datos para
   transferir. Responde solo qué códigos no alcanzan, sin los mililitros.
   ============================================================ */

import { SITE } from '../../../lib/site';
import { allowedOrigins, clientIp, requestOriginAllowed } from '../../../lib/server/capiEvent';
import { getPool } from '../../../lib/server/db';
import { createRateLimiter } from '../../../lib/server/rateLimit';
import { recentStock } from '../../../lib/server/stockLevels';
import { cartShort, parseCartLines } from '../../../lib/stock';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ORIGINS = allowedOrigins(SITE, process.env);
const MAX_BODY = 8 * 1024;
const limiter = createRateLimiter({ windowMs: 60_000, max: 20 });

export async function POST(request: Request) {
  if (!requestOriginAllowed(request.headers.get('origin'), request.headers.get('sec-fetch-site'), ORIGINS)) return Response.json({ error: 'No permitido.' }, { status: 403 });
  const limit = limiter.hit(clientIp(request.headers));
  if (!limit.ok) return Response.json({ error: 'Demasiadas consultas.' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } });
  const text = await request.text();
  if (text.length > MAX_BODY) return Response.json({ error: 'Solicitud inválida.' }, { status: 413 });
  let lines: ReturnType<typeof parseCartLines>;
  try { lines = parseCartLines(JSON.parse(text)); } catch { lines = null; }
  if (!lines) return Response.json({ error: 'Solicitud inválida.' }, { status: 400 });
  try {
    return Response.json({ short: cartShort(lines, await recentStock(getPool())) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[api/stock]', error);
    return Response.json({ error: 'No se pudo consultar el stock.' }, { status: 503 });
  }
}
