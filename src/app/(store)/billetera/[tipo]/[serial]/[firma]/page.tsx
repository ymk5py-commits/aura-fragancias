import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GiftWalletCard, LoyaltyWalletCard } from '../../../../../../components/WalletCard';
import type { GiftCard } from '../../../../../../lib/giftCards';
import { pgWalletStore } from '../../../../../../lib/server/appleService';
import { getPool } from '../../../../../../lib/server/db';
import type { LoyaltyMember } from '../../../../../../lib/server/loyaltyOps';
import { kindFromRouteType, verifyPassToken, walletEnabled } from '../../../../../../lib/server/walletConfig';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tu billetera Äura', robots: { index: false, follow: false } };

type Params = { tipo: string; serial: string; firma: string };

export default async function WalletPage({ params }: { params: Promise<Params> }) {
  const { tipo, serial, firma } = await params;
  const kind = kindFromRouteType(tipo);
  const enabled = walletEnabled();
  if (!enabled.any || !kind || !/^[A-Za-z0-9_-]{1,128}$/.test(serial) || !verifyPassToken(kind, serial, firma)) notFound();
  const stored = await pgWalletStore(getPool()).loadPass(kind, serial);
  if (!stored) notFound();
  const base = `/api/wallet/pase/${tipo}/${serial}/${firma}`;
  const links = { apple: enabled.apple ? base : undefined, google: enabled.google ? `${base}?google=1` : undefined };
  if (kind === 'gift') return <GiftWalletCard card={stored.data as GiftCard} links={links} />;
  const member = stored.data as LoyaltyMember;
  return <LoyaltyWalletCard member={{ name: member.name, stamps: member.stamps, rewardsAvailable: member.rewardsAvailable }} links={links} />;
}
