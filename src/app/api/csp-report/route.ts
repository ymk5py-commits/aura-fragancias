import { clientIp } from '../../../lib/server/capiEvent';
import { describeViolation, isExtensionNoise, parseCspReports } from '../../../lib/server/cspReport';
import { createRateLimiter } from '../../../lib/server/rateLimit';

export const runtime = 'nodejs';

const MAX_BODY = 16 * 1024;
// Por instancia del servidor: frena que alguien llene los registros; el límite fuerte va en el borde.
const limiter = createRateLimiter({ windowMs: 60_000, max: 60 });

/**
 * Recibe los avisos de la Content-Security-Policy en modo de prueba y deja una línea por aviso en los
 * registros del servidor (Vercel → Logs, buscar "csp-report"). No guarda nada ni devuelve datos.
 */
export async function POST(req: Request) {
  const limit = limiter.hit(clientIp(req.headers));
  if (!limit.ok) return new Response(null, { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } });
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY) return new Response(null, { status: 413 });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return new Response(null, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 204 }); // un aviso roto no tiene arreglo: se ignora
  }
  for (const violation of parseCspReports(body)) {
    if (!isExtensionNoise(violation)) console.warn(describeViolation(violation));
  }
  return new Response(null, { status: 204 });
}
