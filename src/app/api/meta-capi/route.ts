import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { SITE } from '../../../lib/site';
import { AdminAuthError, requireAdmin } from '../../../lib/server/adminAuth';
import { allowedOrigins, clientIp, parseCapiEvent, requestOriginAllowed } from '../../../lib/server/capiEvent';
import { createRateLimiter } from '../../../lib/server/rateLimit';

export const runtime = 'nodejs';

const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID || '1238570975103624';
const TOKEN = process.env.META_CAPI_TOKEN;
const TEST_CODE = process.env.META_TEST_EVENT_CODE;
const API_VERSION = 'v21.0';
const ORIGINS = allowedOrigins(SITE, process.env);
const MAX_BODY = 8 * 1024;
// Por instancia del servidor: frena el abuso simple; el límite fuerte va en el borde (Firewall de Vercel / Cloudflare).
const limiter = createRateLimiter({ windowMs: 60_000, max: 30 });

function sha256(v: string): string {
  return crypto.createHash('sha256').update(v).digest('hex');
}
function hashNorm(v?: string): string | undefined {
  if (!v) return undefined;
  return sha256(v.trim().toLowerCase());
}
function hashPhone(v?: string): string | undefined {
  if (!v) return undefined;
  let digits = v.replace(/\D/g, '');
  if (!digits) return undefined;
  // Normalizar a E.164 sin '+': asumir Paraguay (595) si viene con 0 local.
  if (digits.startsWith('0')) digits = '595' + digits.slice(1);
  return sha256(digits);
}

/**
 * Conversions API de Meta. Recibe eventos del cliente (o del admin) y los
 * reenvía server-side con el MISMO event_id para dedup contra el Pixel.
 * El token vive solo en el servidor (META_CAPI_TOKEN, sin NEXT_PUBLIC).
 *
 * Sin sesión solo se acepta Lead (lo manda el checkout); Purchase y el resto exigen
 * sesión de administradora, así nadie de afuera puede inventar ventas en tu Pixel.
 */
export async function POST(req: NextRequest) {
  if (!requestOriginAllowed(req.headers.get('origin'), req.headers.get('sec-fetch-site'), ORIGINS)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  const ip = clientIp(req.headers);
  const limit = limiter.hit(ip);
  if (!limit.ok) {
    return NextResponse.json({ ok: false }, { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } });
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  let admin = false;
  if (req.headers.get('authorization')) {
    try {
      await requireAdmin(req);
      admin = true;
    } catch (error) {
      if (error instanceof AdminAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
      return NextResponse.json({ ok: false }, { status: 503 });
    }
  }

  const parsed = parseCapiEvent(body, { admin, siteOrigins: ORIGINS });
  if ('error' in parsed) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });

  if (!TOKEN) {
    // Sin token configurado el endpoint es un no-op silencioso (no rompe el cliente).
    return NextResponse.json({ ok: false, skipped: 'META_CAPI_TOKEN no configurado' }, { status: 200 });
  }

  const e = parsed.event;
  const userData: Record<string, unknown> = {};
  if (e.userData.email) userData.em = [hashNorm(e.userData.email)];
  const phone = hashPhone(e.userData.phone);
  if (phone) userData.ph = [phone];
  if (e.userData.firstName) userData.fn = [hashNorm(e.userData.firstName)];
  if (e.userData.city) userData.ct = [hashNorm(e.userData.city)];
  if (e.fbp) userData.fbp = e.fbp; // RAW — nunca hashear
  if (e.fbc) userData.fbc = e.fbc; // RAW
  if (ip !== 'desconocida') userData.client_ip_address = ip;
  const ua = req.headers.get('user-agent');
  if (ua) userData.client_user_agent = ua.slice(0, 500);

  const customData: Record<string, unknown> = {};
  if (e.value !== undefined) customData.value = e.value; // PYG entero
  if (e.currency) customData.currency = e.currency;
  if (e.contentIds) {
    customData.content_ids = e.contentIds;
    customData.content_type = 'product';
  }
  if (e.contents) customData.contents = e.contents;
  if (e.numItems !== undefined) customData.num_items = e.numItems;

  const event = {
    event_name: e.eventName,
    event_time: e.eventTime,
    event_id: e.eventId,
    event_source_url: e.eventSourceUrl,
    action_source: e.actionSource,
    user_data: userData,
    custom_data: customData,
  };
  const payload: Record<string, unknown> = { data: [event] };
  if (TEST_CODE) payload.test_event_code = TEST_CODE;

  try {
    const res = await fetch(`https://graph.facebook.com/${API_VERSION}/${PIXEL_ID}/events?access_token=${TOKEN}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    // El detalle de Meta solo lo ve el panel; un visitante recibe únicamente si salió bien.
    if (admin) return NextResponse.json({ ok: res.ok, meta: json }, { status: res.ok ? 200 : 502 });
    return NextResponse.json({ ok: res.ok }, { status: 200 });
  } catch (error) {
    console.warn('[Äura] Conversions API sin respuesta:', error instanceof Error ? error.message : 'error de red');
    return NextResponse.json(admin ? { ok: false, error: 'No se pudo contactar a Meta.' } : { ok: false }, { status: 200 });
  }
}
