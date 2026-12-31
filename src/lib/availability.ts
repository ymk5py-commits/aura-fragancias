import type { Perfume } from '../types';

type WithStock = Pick<Perfume, 'soldOut'>;

export const isSoldOut = (perfume: WithStock, size: string) => perfume.soldOut?.includes(size) ?? false;

/** La presentación pedida si tiene stock; si no, la más grande que entra. Sin ninguna disponible, la pedida. */
export function sizeInStock(perfume: WithStock, sizes: string[], wanted: string): string {
  if (!isSoldOut(perfume, wanted)) return wanted;
  return [...sizes].reverse().find((size) => !isSoldOut(perfume, size)) ?? wanted;
}
