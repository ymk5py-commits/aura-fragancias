// Alta en la tarjeta de sellos desde /tarjeta. Lógica separada de la ruta para probarla sin base.
// Nunca muestra datos de otro miembro: un celular ya anotado recibe un mensaje fijo.
import { normalizePhone, validateName } from '../validation';
import { walletEnabled, walletPath } from './walletConfig';

type Create = (input: { name: string; phone: string }) => Promise<{ id: string } | { exists: true }>;
type Reply = { status: number; body: Record<string, unknown> };

const MAX_BODY = 2048;
const LIMIT = 5;
const WINDOW_MS = 60 * 60 * 1000;
const attempts = new Map<string, number[]>();

export const SIGNUP_EXISTS = 'Ese celular ya tiene tarjeta. Escribinos por WhatsApp y te la reenviamos.';

export function resetSignupLimits() {
  attempts.clear();
}

function limited(ip: string, now: number): boolean {
  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= LIMIT) {
    attempts.set(ip, recent);
    return true;
  }
  recent.push(now);
  attempts.set(ip, recent);
  if (attempts.size > 10_000) for (const [key, times] of attempts) if (!times.some((t) => now - t < WINDOW_MS)) attempts.delete(key);
  return false;
}

export async function signup(rawBody: string, ip: string, create: Create, now = Date.now()): Promise<Reply> {
  if (!walletEnabled().any) return { status: 404, body: { error: 'No disponible.' } };
  if (rawBody.length > MAX_BODY) return { status: 413, body: { error: 'La solicitud es demasiado grande.' } };
  if (limited(ip || 'sin-ip', now)) return { status: 429, body: { error: 'Demasiados intentos. Probá de nuevo en un rato.' } };
  let input: { name?: unknown; phone?: unknown; consent?: unknown };
  try {
    input = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: 'Solicitud inválida.' } };
  }
  if (!input || typeof input !== 'object') return { status: 400, body: { error: 'Solicitud inválida.' } };
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  const nameError = validateName(name);
  if (nameError) return { status: 400, body: { error: nameError } };
  const phone = normalizePhone(String(input.phone ?? ''));
  if (!phone) return { status: 400, body: { error: 'Escribí un celular paraguayo válido, ej.: 0981 123 456.' } };
  if (input.consent !== true) return { status: 400, body: { error: 'Para tener la tarjeta tenés que aceptar recibir novedades de Äura en tu billetera.' } };
  const result = await create({ name, phone });
  if ('exists' in result) return { status: 409, body: { error: SIGNUP_EXISTS } };
  return { status: 200, body: { url: walletPath('loyalty', result.id) } };
}
