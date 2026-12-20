import type { Metadata } from 'next';
import LoyaltySignup from '../../../components/LoyaltySignup';
import { LOYALTY_GOAL, LOYALTY_REWARD } from '../../../lib/loyalty';

export const metadata: Metadata = {
  title: 'Tarjeta de sellos Äura | Tu sexta compra trae regalo',
  description: `Sumá un sello por cada compra en Äura. Con ${LOYALTY_GOAL} sellos ganás ${LOYALTY_REWARD}. Guardala gratis en la billetera de tu celular.`,
  alternates: { canonical: '/tarjeta' },
};

export default function TarjetaPage() {
  return <LoyaltySignup />;
}
