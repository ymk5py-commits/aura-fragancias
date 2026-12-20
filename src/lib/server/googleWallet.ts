// Google Wallet por REST: enlace «Agregar a Google Wallet» (JWT firmado), actualizaciones de los
// objetos y novedades con aviso. Sin SDK: jose firma con la clave de la cuenta de servicio.
import { SignJWT, importPKCS8 } from 'jose';
import { giftCardState, type GiftCard } from '../giftCards';
import { LOYALTY_GOAL, LOYALTY_REWARD } from '../loyalty';
import { SITE } from '../site';
import type { LoyaltyMember } from './loyaltyOps';
import { googleConfig, type PassKind } from './walletConfig';

type GoogleConfig = { issuerId: string; email: string; key: string };
type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;

const API = 'https://walletobjects.googleapis.com/walletobjects/v1';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';
const COLOR = '#580c17';

export function googleConfigOrThrow(): GoogleConfig {
  const cfg = googleConfig();
  if (!cfg) throw new Error('Google Wallet no está configurado.');
  return cfg;
}

const logo = { sourceUri: { uri: `${SITE}/wallet/icon@3x.png` }, contentDescription: { defaultValue: { language: 'es', value: 'Äura' } } };
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const money = (amount: number) => `Gs. ${amount.toLocaleString('es-PY')}`;

export const loyaltyClassId = (cfg: GoogleConfig) => `${cfg.issuerId}.aura-sellos`;
export const giftClassId = (cfg: GoogleConfig) => `${cfg.issuerId}.aura-regalo`;
export const loyaltyObjectId = (cfg: GoogleConfig, serial: string) => `${cfg.issuerId}.aura-sellos-${serial}`;
export const giftObjectId = (cfg: GoogleConfig, serial: string) => `${cfg.issuerId}.aura-regalo-${serial}`;

export function loyaltyClass(cfg: GoogleConfig) {
  return { id: loyaltyClassId(cfg), issuerName: 'Äura Fragancias', programName: 'Tarjeta de sellos Äura', programLogo: logo, hexBackgroundColor: COLOR, reviewStatus: 'UNDER_REVIEW' };
}

export function giftClass(cfg: GoogleConfig) {
  return { id: giftClassId(cfg), issuerName: 'Äura Fragancias', merchantName: 'Äura Fragancias', programLogo: logo, hexBackgroundColor: COLOR, reviewStatus: 'UNDER_REVIEW' };
}

export function loyaltyObject(member: LoyaltyMember, cfg: GoogleConfig) {
  return {
    id: loyaltyObjectId(cfg, member.id),
    classId: loyaltyClassId(cfg),
    state: 'ACTIVE',
    accountId: member.id.slice(0, 8).toUpperCase(),
    accountName: firstName(member.name),
    loyaltyPoints: { label: `Sellos (de ${LOYALTY_GOAL})`, balance: { int: member.stamps } },
    secondaryLoyaltyPoints: { label: 'Premios', balance: { int: member.rewardsAvailable } },
    barcode: { type: 'QR_CODE', value: member.id, alternateText: 'Mostrala al comprar' },
    textModulesData: [{ id: 'premio', header: `Con ${LOYALTY_GOAL} sellos`, body: LOYALTY_REWARD }],
  };
}

export function giftObject(card: GiftCard, cfg: GoogleConfig) {
  const state = giftCardState(card);
  return {
    id: giftObjectId(cfg, card.id),
    classId: giftClassId(cfg),
    state: state === 'Activa' ? 'ACTIVE' : state === 'Vencida' ? 'EXPIRED' : 'INACTIVE',
    cardNumber: card.orderCode,
    balance: { micros: String(card.balance * 1_000_000), currencyCode: 'PYG' },
    balanceUpdateTime: { date: new Date().toISOString() },
    validTimeInterval: { end: { date: new Date(card.expiresAt).toISOString() } },
    barcode: { type: 'QR_CODE', value: card.code, alternateText: 'Código de canje' },
    textModulesData: [
      { id: 'para', header: 'Para', body: card.recipient || 'A definir' },
      { id: 'de', header: 'De', body: card.sender || card.customer },
      { id: 'monto', header: 'Monto', body: money(card.amount) },
      ...(card.message ? [{ id: 'mensaje', header: 'Mensaje', body: card.message }] : []),
    ],
  };
}

export async function googleSaveUrl(kind: PassKind, data: LoyaltyMember | GiftCard): Promise<string> {
  const cfg = googleConfigOrThrow();
  const payload = kind === 'loyalty'
    ? { loyaltyClasses: [loyaltyClass(cfg)], loyaltyObjects: [loyaltyObject(data as LoyaltyMember, cfg)] }
    : { giftCardClasses: [giftClass(cfg)], giftCardObjects: [giftObject(data as GiftCard, cfg)] };
  const jwt = await new SignJWT({ typ: 'savetowallet', origins: [SITE], payload })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(cfg.email)
    .setAudience('google')
    .setIssuedAt()
    .sign(await importPKCS8(cfg.key, 'RS256'));
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

let cachedToken: { value: string; expiresAt: number; email: string } | null = null;

export function resetGoogleToken() {
  cachedToken = null;
}

async function accessToken(cfg: GoogleConfig, fetchImpl: FetchLike): Promise<string> {
  if (cachedToken && cachedToken.email === cfg.email && cachedToken.expiresAt - 60_000 > Date.now()) return cachedToken.value;
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(cfg.email)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(await importPKCS8(cfg.key, 'RS256'));
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  });
  if (!res.ok) throw new Error(`Google Wallet respondió ${res.status} al pedir acceso.`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error('Google Wallet no devolvió acceso.');
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000, email: cfg.email };
  return cachedToken.value;
}

async function call(cfg: GoogleConfig, fetchImpl: FetchLike, method: string, path: string, body: unknown, okStatuses: number[] = []): Promise<'ok' | 'missing'> {
  const token = await accessToken(cfg, fetchImpl);
  const res = await fetchImpl(`${API}/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 404) return 'missing';
  if (okStatuses.includes(res.status)) return 'ok';
  if (!res.ok) throw new Error(`Google Wallet respondió ${res.status}.`);
  return 'ok';
}

export async function googleUpdate(kind: PassKind, data: LoyaltyMember | GiftCard, fetchImpl: FetchLike = fetch): Promise<'ok' | 'missing'> {
  const cfg = googleConfigOrThrow();
  return kind === 'loyalty'
    ? call(cfg, fetchImpl, 'PATCH', `loyaltyObject/${encodeURIComponent(loyaltyObjectId(cfg, data.id))}`, loyaltyObject(data as LoyaltyMember, cfg))
    : call(cfg, fetchImpl, 'PATCH', `giftCardObject/${encodeURIComponent(giftObjectId(cfg, data.id))}`, giftObject(data as GiftCard, cfg));
}

/** El id del mensaje es fijo por promo: si se reintenta, Google responde 409 y no se repite el aviso. */
export async function googleMessage(serial: string, promo: { id: string; title: string; body: string }, fetchImpl: FetchLike = fetch): Promise<'ok' | 'missing'> {
  const cfg = googleConfigOrThrow();
  return call(cfg, fetchImpl, 'POST', `loyaltyObject/${encodeURIComponent(loyaltyObjectId(cfg, serial))}/addMessage`, {
    message: { id: `novedad-${promo.id}`, header: promo.title, body: promo.body, messageType: 'TEXT_AND_NOTIFY' },
  }, [409]);
}

export async function googleExpire(serial: string, fetchImpl: FetchLike = fetch): Promise<'ok' | 'missing'> {
  const cfg = googleConfigOrThrow();
  return call(cfg, fetchImpl, 'PATCH', `loyaltyObject/${encodeURIComponent(loyaltyObjectId(cfg, serial))}`, { state: 'EXPIRED' });
}
