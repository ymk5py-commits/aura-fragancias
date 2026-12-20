// Configuración y firmas de la billetera del celular. Solo servidor: WALLET_SECRET y las claves de
// Apple y Google viven en las variables de Coolify, nunca en el repo (que es público).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { SITE } from '../site';

export type PassKind = 'loyalty' | 'gift';

const MIN_SECRET = 32;

function secret(): string | null {
  const value = process.env.WALLET_SECRET;
  return value && value.length >= MIN_SECRET ? value : null;
}

const fromBase64 = (value: string | undefined) => (value ? Buffer.from(value, 'base64').toString('utf8') : '');

export function appleConfig(): { passTypeId: string; teamId: string; cert: string; key: string; passphrase?: string; wwdr: string } | null {
  const passTypeId = process.env.APPLE_PASS_TYPE_ID;
  const teamId = process.env.APPLE_TEAM_ID;
  const cert = fromBase64(process.env.APPLE_PASS_CERT);
  const key = fromBase64(process.env.APPLE_PASS_KEY);
  const wwdr = fromBase64(process.env.APPLE_WWDR_CERT);
  if (!passTypeId || !teamId || !cert || !key || !wwdr) return null;
  return { passTypeId, teamId, cert, key, passphrase: process.env.APPLE_PASS_KEY_PASSPHRASE || undefined, wwdr };
}

export function googleConfig(): { issuerId: string; email: string; key: string } | null {
  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID;
  const email = process.env.GOOGLE_WALLET_SA_EMAIL;
  const key = fromBase64(process.env.GOOGLE_WALLET_SA_KEY);
  if (!issuerId || !email || !key) return null;
  return { issuerId, email, key };
}

export function walletEnabled(): { any: boolean; apple: boolean; google: boolean } {
  if (!secret()) return { any: false, apple: false, google: false };
  return { any: true, apple: appleConfig() !== null, google: googleConfig() !== null };
}

/** Token del pase y firma de sus enlaces: HMAC-SHA256(WALLET_SECRET, tipo + ':' + serial) en hex. */
export function passToken(kind: PassKind, serial: string): string {
  const key = secret();
  if (!key) throw new Error('La billetera no está configurada.');
  return createHmac('sha256', key).update(`${kind}:${serial}`).digest('hex');
}

export function verifyPassToken(kind: PassKind, serial: string, token: unknown): boolean {
  if (!secret() || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(passToken(kind, serial), 'hex'), Buffer.from(token, 'hex'));
}

/** Ruta firmada de la página del pase (relativa, para usar dentro de la misma web). */
export function walletPath(kind: PassKind, serial: string): string {
  return `/billetera/${kind === 'gift' ? 'regalo' : 'tarjeta'}/${serial}/${passToken(kind, serial)}`;
}

/** Enlace completo para mandar por WhatsApp. */
export function walletLink(kind: PassKind, serial: string): string {
  return `${SITE}${walletPath(kind, serial)}`;
}

export const kindFromRouteType = (tipo: string): PassKind | null => (tipo === 'tarjeta' ? 'loyalty' : tipo === 'regalo' ? 'gift' : null);
