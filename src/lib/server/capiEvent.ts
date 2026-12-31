/**
 * Validación de lo que /api/meta-capi reenvía a Meta con el token del servidor.
 * El navegador de un visitante solo puede mandar Lead; Purchase y el resto los manda el panel
 * con sesión de administradora. Lo demás se descarta o se rechaza.
 */

export const PUBLIC_EVENTS: readonly string[] = ['Lead'];
export const ADMIN_EVENTS: readonly string[] = ['Lead', 'Purchase', 'ViewContent', 'AddToCart', 'InitiateCheckout'];
const ACTION_SOURCES: readonly string[] = ['website', 'chat', 'physical_store', 'system_generated', 'email', 'phone_call', 'other'];
const MAX_AMOUNT = 1_000_000_000; // guaraníes
const DAY = 86_400;

export interface CleanCapiEvent {
  eventName: string;
  eventId: string;
  eventTime: number; // segundos
  eventSourceUrl?: string;
  actionSource: string;
  value?: number;
  currency?: string;
  contentIds?: string[];
  contents?: { id: string; quantity: number; item_price: number }[];
  numItems?: number;
  userData: { email?: string; phone?: string; firstName?: string; city?: string };
  fbp?: string;
  fbc?: string;
}

export type CapiParse = { ok: true; event: CleanCapiEvent } | { ok: false; error: string; status: 400 | 401 };

const fail = (error: string, status: 400 | 401 = 400): CapiParse => ({ ok: false, error, status });
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const absent = (v: unknown) => v === undefined || v === null;
const text = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max ? v.trim() : undefined;
const amount = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_AMOUNT ? v : undefined;
const whole = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;

export function parseCapiEvent(input: unknown, opts: { admin: boolean; siteOrigins: readonly string[]; now?: number }): CapiParse {
  const nowSeconds = Math.floor((opts.now ?? Date.now()) / 1000);
  if (!isRecord(input)) return fail('Solicitud inválida.');

  const eventName = typeof input.eventName === 'string' ? input.eventName : '';
  if (!ADMIN_EVENTS.includes(eventName)) return fail('Evento no permitido.');
  if (!opts.admin && !PUBLIC_EVENTS.includes(eventName)) return fail('Acceso administrativo requerido.', 401);

  const eventId = typeof input.eventId === 'string' && /^[A-Za-z0-9_.:-]{6,100}$/.test(input.eventId) ? input.eventId : undefined;
  if (!eventId) return fail('Solicitud inválida.');

  let actionSource = 'website';
  if (opts.admin && !absent(input.actionSource)) {
    if (typeof input.actionSource !== 'string' || !ACTION_SOURCES.includes(input.actionSource)) return fail('Solicitud inválida.');
    actionSource = input.actionSource;
  }

  const event: CleanCapiEvent = { eventName, eventId, eventTime: nowSeconds, actionSource, userData: {} };

  // Una hora fuera de la ventana de Meta (7 días atrás) se reemplaza por la actual.
  const t = whole(input.eventTime, 0, Number.MAX_SAFE_INTEGER);
  if (t !== undefined && t >= nowSeconds - 7 * DAY && t <= nowSeconds + 300) event.eventTime = t;

  if (typeof input.eventSourceUrl === 'string' && input.eventSourceUrl.length <= 2000) {
    try {
      if (opts.siteOrigins.includes(new URL(input.eventSourceUrl).origin)) event.eventSourceUrl = input.eventSourceUrl;
    } catch { /* URL inválida: se descarta */ }
  }

  if (!absent(input.value)) {
    const value = amount(input.value);
    if (value === undefined) return fail('Solicitud inválida.');
    event.value = value;
  }
  if (!absent(input.currency)) {
    if (typeof input.currency !== 'string' || !/^[A-Z]{3}$/.test(input.currency)) return fail('Solicitud inválida.');
    event.currency = input.currency;
  }
  if (!absent(input.numItems)) {
    const numItems = whole(input.numItems, 0, 10_000);
    if (numItems === undefined) return fail('Solicitud inválida.');
    event.numItems = numItems;
  }
  if (!absent(input.contentIds)) {
    if (!Array.isArray(input.contentIds) || input.contentIds.length > 50) return fail('Solicitud inválida.');
    const ids = input.contentIds.map((id) => text(id, 64));
    if (ids.some((id) => id === undefined)) return fail('Solicitud inválida.');
    event.contentIds = ids as string[];
  }
  if (!absent(input.contents)) {
    if (!Array.isArray(input.contents) || input.contents.length > 50) return fail('Solicitud inválida.');
    const contents: NonNullable<CleanCapiEvent['contents']> = [];
    for (const c of input.contents) {
      if (!isRecord(c)) return fail('Solicitud inválida.');
      const id = text(c.id, 64);
      const quantity = whole(c.quantity, 1, 1000);
      const price = amount(c.item_price);
      if (id === undefined || quantity === undefined || price === undefined) return fail('Solicitud inválida.');
      contents.push({ id, quantity, item_price: price });
    }
    event.contents = contents;
  }

  // Datos de contacto: los que no cumplen se descartan (Meta los usa solo para emparejar, ya hasheados).
  if (isRecord(input.userData)) {
    const u = input.userData;
    const email = text(u.email, 254);
    if (email && email.includes('@')) event.userData.email = email;
    const phone = text(u.phone, 32);
    if (phone) event.userData.phone = phone;
    const firstName = text(u.firstName, 80);
    if (firstName) event.userData.firstName = firstName;
    const city = text(u.city, 120);
    if (city) event.userData.city = city;
  }
  if (typeof input.fbp === 'string' && /^fb\.[0-9]\.[0-9]{10,16}\.[0-9]{1,20}$/.test(input.fbp)) event.fbp = input.fbp;
  if (typeof input.fbc === 'string' && /^fb\.[0-9]\.[0-9]{10,16}\.[A-Za-z0-9_-]{1,200}$/.test(input.fbc)) event.fbc = input.fbc;

  return { ok: true, event };
}

/** Orígenes desde los que el propio sitio llama a la API (dominio canónico, apex y despliegues de Vercel). */
export function allowedOrigins(site: string, env: Record<string, string | undefined> = {}): string[] {
  const url = new URL(site);
  const list = new Set<string>([url.origin]);
  if (url.hostname.startsWith('www.')) list.add(`${url.protocol}//${url.hostname.slice(4)}`);
  for (const host of [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_URL, env.VERCEL_BRANCH_URL]) if (host) list.add(`https://${host}`);
  if (env.NODE_ENV !== 'production') for (const port of [3000, 3011, 3012, 3013]) list.add(`http://localhost:${port}`);
  return [...list];
}

/**
 * Frena el abuso desde otros sitios web. Un script fuera de un navegador no manda Origin y no se
 * puede distinguir: a ese lo limitan el resto de las capas (validación, límite por IP).
 */
export function requestOriginAllowed(origin: string | null, secFetchSite: string | null, siteOrigins: readonly string[]): boolean {
  if (secFetchSite === 'cross-site') return false;
  if (origin) return siteOrigins.includes(origin);
  return true;
}

/**
 * IP del visitante según el proxy que haya delante (Vercel, Cloudflare o el servidor propio).
 * La cabecera de Vercel solo vale en Vercel: en otro lado la puede escribir cualquiera.
 */
export function clientIp(headers: { get(name: string): string | null }, onVercel = Boolean(process.env.VERCEL)): string {
  return (
    (onVercel && headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim()) ||
    headers.get('cf-connecting-ip')?.trim() ||
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'desconocida'
  );
}
