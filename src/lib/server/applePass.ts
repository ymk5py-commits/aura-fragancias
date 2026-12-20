// Pases de Apple Wallet (tarjeta de sellos y Gift Card), firmados con passkit-generator.
// Los campos con changeMessage hacen que el cambio aparezca como aviso en la pantalla bloqueada.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PKPass } from 'passkit-generator';
import { giftCardState, type GiftCard } from '../giftCards';
import { LOYALTY_GOAL, LOYALTY_REWARD } from '../loyalty';
import { SITE } from '../site';
import type { LoyaltyMember } from './loyaltyOps';
import { appleConfig, passToken, type PassKind } from './walletConfig';

const COLORS = { backgroundColor: 'rgb(88, 12, 23)', foregroundColor: 'rgb(248, 245, 240)', labelColor: 'rgb(196, 162, 117)' };
const money = (amount: number) => `Gs. ${amount.toLocaleString('es-PY')}`;
const dateText = (timestamp: number) => new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', dateStyle: 'medium' }).format(timestamp);
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

function requireApple() {
  const cfg = appleConfig();
  if (!cfg) throw new Error('Apple Wallet no está configurado.');
  return cfg;
}

function base(kind: PassKind, serial: string, description: string) {
  const cfg = requireApple();
  const lat = Number(process.env.WALLET_STORE_LAT);
  const lng = Number(process.env.WALLET_STORE_LNG);
  const hasLocation = process.env.WALLET_STORE_LAT && process.env.WALLET_STORE_LNG && Number.isFinite(lat) && Number.isFinite(lng);
  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.passTypeId,
    teamIdentifier: cfg.teamId,
    serialNumber: serial,
    organizationName: 'Äura Fragancias',
    description,
    ...COLORS,
    webServiceURL: `${SITE}/api/wallet/apple`,
    authenticationToken: passToken(kind, serial),
    ...(hasLocation ? { locations: [{ latitude: lat, longitude: lng }] } : {}),
  };
}

const howItWorks = `Sumás un sello por cada compra en la web, en el local o por WhatsApp. Con ${LOYALTY_GOAL} sellos ganás ${LOYALTY_REWARD}.`;

export function loyaltyPassJson(member: LoyaltyMember, promo?: { title: string; body: string }): Record<string, unknown> {
  return {
    ...base('loyalty', member.id, 'Tarjeta de sellos Äura'),
    barcodes: [{ format: 'PKBarcodeFormatQR', message: member.id, messageEncoding: 'iso-8859-1', altText: 'Mostrala al comprar' }],
    storeCard: {
      headerFields: [{ key: 'premios', label: 'PREMIOS', value: member.rewardsAvailable, changeMessage: '¡Ganaste un decant! Premios: %@' }],
      secondaryFields: [
        { key: 'sellos', label: 'SELLOS', value: `${member.stamps} de ${LOYALTY_GOAL}`, changeMessage: 'Ya tenés %@ sellos' },
        { key: 'premio', label: `CON ${LOYALTY_GOAL} SELLOS`, value: LOYALTY_REWARD },
      ],
      auxiliaryFields: [{ key: 'nombre', label: 'TARJETA DE', value: firstName(member.name) }],
      backFields: [
        { key: 'novedad', label: 'Novedad', value: promo ? `${promo.title}: ${promo.body}` : 'Sin novedades por ahora.', changeMessage: '%@' },
        { key: 'como', label: 'Cómo funciona', value: howItWorks },
        { key: 'web', label: 'Tienda', value: SITE },
      ],
    },
  };
}

export function giftPassJson(card: GiftCard): Record<string, unknown> {
  const active = giftCardState(card) === 'Activa';
  return {
    ...base('gift', card.id, 'Gift Card Äura'),
    expirationDate: new Date(card.expiresAt).toISOString(),
    ...(active ? {} : { voided: true }),
    barcodes: [{ format: 'PKBarcodeFormatQR', message: card.code, messageEncoding: 'iso-8859-1', altText: 'Código de canje' }],
    storeCard: {
      headerFields: [{ key: 'estado', label: 'GIFT CARD', value: giftCardState(card) }],
      primaryFields: [{ key: 'saldo', label: 'SALDO', value: money(card.balance), changeMessage: 'Tu saldo ahora es %@' }],
      secondaryFields: [
        { key: 'para', label: 'PARA', value: card.recipient || 'A definir' },
        { key: 'vence', label: 'VENCE', value: dateText(card.expiresAt) },
      ],
      auxiliaryFields: [{ key: 'de', label: 'DE', value: card.sender || card.customer }, { key: 'monto', label: 'MONTO', value: money(card.amount) }],
      backFields: [
        ...(card.message ? [{ key: 'mensaje', label: 'Mensaje', value: card.message }] : []),
        { key: 'canje', label: 'Cómo usarla', value: 'Mostrá este código al comprar en la web, en el local o por WhatsApp. Se puede usar en varias compras hasta agotar el saldo.' },
        { key: 'pedido', label: 'Pedido', value: card.orderCode },
      ],
    },
  };
}

const ASSETS = join(process.cwd(), 'public', 'wallet');
const asset = (file: string) => readFileSync(join(ASSETS, file));

function images(stamps?: number): Record<string, Buffer> {
  const files: Record<string, Buffer> = {};
  for (const suffix of ['', '@2x', '@3x']) {
    files[`icon${suffix}.png`] = asset(`icon${suffix}.png`);
    files[`logo${suffix}.png`] = asset(`logo${suffix}.png`);
    if (stamps !== undefined) files[`strip${suffix}.png`] = asset(`strip-${Math.min(Math.max(stamps, 0), LOYALTY_GOAL - 1)}${suffix}.png`);
  }
  return files;
}

export async function buildApplePass(kind: PassKind, data: LoyaltyMember | GiftCard, promo?: { title: string; body: string }): Promise<Buffer> {
  const cfg = requireApple();
  const json = kind === 'loyalty' ? loyaltyPassJson(data as LoyaltyMember, promo) : giftPassJson(data as GiftCard);
  const pass = new PKPass(
    { ...images(kind === 'loyalty' ? (data as LoyaltyMember).stamps : undefined), 'pass.json': Buffer.from(JSON.stringify(json)) },
    { wwdr: cfg.wwdr, signerCert: cfg.cert, signerKey: cfg.key, signerKeyPassphrase: cfg.passphrase },
  );
  return pass.getAsBuffer();
}
