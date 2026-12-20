// Llamadas del panel a la billetera. Las tablas no tienen RLS para el navegador: todo pasa por
// /api/admin/<operación>, que verifica la sesión del admin en el servidor.
import { adminCall } from './adminApi';

export type WalletMember = { id: string; name: string; phone: string; stamps: number; rewardsAvailable: number; rewardsRedeemed: number; consentAt: string; createdAt: string; updatedAt: string };
export type WalletEvent = { id: string; kind: string; reference: string; delta: number; stampsAfter: number; rewardsAfter: number; createdAt: string };
export type WalletSummary = {
  enabled: { any: boolean; apple: boolean; google: boolean };
  members: number; rewardsPending: number; appleDevices: number; outboxPending: number;
  outboxErrors: { kind: string; error: string; attempts: number }[];
  lastPromo: { title: string; body: string; createdAt: string; recipients: number } | null;
  nextPromoAt: number;
};

export const walletSummary = () => adminCall<WalletSummary>('wallet-summary', {});
export const walletMembers = (query: string) => adminCall<WalletMember[]>('wallet-members', { query });
export const walletMember = (id: string) => adminCall<{ member: WalletMember; events: WalletEvent[] }>('wallet-member', { id });
export const walletLink = (kind: 'loyalty' | 'gift', serial: string) => adminCall<{ url: string }>('wallet-links', { kind, serial }).then((r) => r.url);
export const stampSale = (memberId: string, saleId: string) => adminCall<{ changed: boolean; phoneMatches: boolean | null }>('loyalty-stamp', { memberId, saleId });
export const redeemReward = (memberId: string, operationId: string) => adminCall('loyalty-redeem', { memberId, operationId });
export const adjustStamps = (memberId: string, delta: 1 | -1, reason: string, operationId: string) => adminCall('loyalty-adjust', { memberId, delta, reason, operationId });
export const deleteMember = (memberId: string, confirmPhone: string) => adminCall('loyalty-delete', { memberId, confirmPhone });
export const sendPromo = (title: string, body: string) => adminCall<{ promoId: string }>('wallet-promo', { title, body });
export const retryOutbox = () => adminCall('wallet-retry', {});
