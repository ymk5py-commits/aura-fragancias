// Reglas de la tarjeta de sellos Äura. Lógica pura: la usan las transacciones del servidor,
// los pases de la billetera y el panel. Para cambiar la meta o el premio se edita y se despliega.
import { isGiftCard } from './giftCards';

export const LOYALTY_GOAL = 6;
export const LOYALTY_REWARD = '1 decant de regalo';
export const PROMO_TITLE_MAX = 40;
export const PROMO_BODY_MAX = 140;
export const PROMO_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export type LoyaltyState = { stamps: number; rewardsAvailable: number; rewardsRedeemed: number };

/** Suma un sello; al llegar a la meta los sellos vuelven a cero y se gana un premio. */
export function addStamp(s: LoyaltyState): LoyaltyState {
  const stamps = s.stamps + 1;
  return stamps >= LOYALTY_GOAL
    ? { ...s, stamps: 0, rewardsAvailable: s.rewardsAvailable + 1 }
    : { ...s, stamps };
}

/** Deshace un sello. Si el sello ya se convirtió en un premio sin canjear, se deshace el premio. */
export function removeStamp(s: LoyaltyState): { state: LoyaltyState; changed: boolean } {
  if (s.stamps > 0) return { state: { ...s, stamps: s.stamps - 1 }, changed: true };
  if (s.rewardsAvailable > 0) return { state: { ...s, stamps: LOYALTY_GOAL - 1, rewardsAvailable: s.rewardsAvailable - 1 }, changed: true };
  return { state: { ...s }, changed: false };
}

export function redeemReward(s: LoyaltyState): LoyaltyState {
  if (s.rewardsAvailable <= 0) throw new Error('No hay premios para canjear.');
  return { ...s, rewardsAvailable: s.rewardsAvailable - 1, rewardsRedeemed: s.rewardsRedeemed + 1 };
}

/** Un pedido da sello si trae al menos un perfume (las Gift Cards solas no cuentan). */
export function orderEarnsStamp(order: { items: { code?: string }[] }): boolean {
  return order.items.some((item) => !isGiftCard(item));
}

export function validatePromo(title: string, body: string): string | null {
  const t = String(title ?? '').trim();
  const b = String(body ?? '').trim();
  if (!t) return 'Escribí un título.';
  if (t.length > PROMO_TITLE_MAX) return `El título puede tener hasta ${PROMO_TITLE_MAX} caracteres.`;
  if (!b) return 'Escribí el texto de la novedad.';
  if (b.length > PROMO_BODY_MAX) return `El texto puede tener hasta ${PROMO_BODY_MAX} caracteres.`;
  return null;
}
