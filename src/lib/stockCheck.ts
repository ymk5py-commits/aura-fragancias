import type { CartItem } from '../types';
import { isGiftCard } from './giftCards';

/**
 * Pregunta al servidor si alcanza el stock del carrito, antes de mostrar los datos para transferir.
 * Devuelve qué hay que cambiar, o null si alcanza. Si no se puede consultar no frena la compra:
 * el control definitivo es al confirmar el pedido en el panel.
 */
export async function cartStockIssue(cart: CartItem[]): Promise<string | null> {
  const perfumes = cart.filter((item) => !isGiftCard(item));
  if (!perfumes.length) return null;
  try {
    const response = await fetch('/api/stock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: perfumes.map((item) => ({ code: item.perfume.code, size: item.size, quantity: item.quantity })) }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return null;
    const { short } = (await response.json()) as { short: { code: string; soldOut: boolean }[] };
    if (!short.length) return null;
    return short.map(({ code, soldOut }) => {
      const name = perfumes.find((item) => item.perfume.code.trim().toUpperCase() === code)?.perfume.name ?? code;
      return soldOut
        ? `${name} se quedó sin stock: quitala para continuar.`
        : `No nos alcanza ${name} para esa cantidad: elegí menos unidades o una presentación más chica.`;
    }).join(' ');
  } catch {
    return null;
  }
}
