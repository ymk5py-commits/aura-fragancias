'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { CartItem, Perfume, GiftCardDetails } from '../types';
import { GIFT_CARD_PRODUCT, isGiftCard, normalizeGiftCardDetails, validateGiftCardAmount } from '../lib/giftCards';
import { useSettings } from './SettingsContext';
import { useProducts } from './ProductsContext';
import { isSoldOut } from '../lib/availability';
import { trackEvent } from '../lib/pixel';
import { newEventId } from '../lib/tracking';
import { toItem, gaAddToCart } from '../lib/gtag';

interface CartContextValue {
  cart: CartItem[];
  cartCount: number;
  addToCart: (perfume: Perfume, size: string, quantity?: number) => void;
  addGiftCard: (amount: number, details: GiftCardDetails) => void;
  updateQuantity: (id: string, delta: number) => void;
  removeFromCart: (id: string) => void;
  clearCart: () => void;
  showCheckout: boolean;
  openCart: () => void;
  closeCheckout: () => void;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  goToCheckout: () => void;
  notification: string | null;
  showNotification: (msg: string) => void;
  appliedDiscount: number;
  applyWelcomeDiscount: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart debe usarse dentro de CartProvider');
  return ctx;
};

const STORAGE_KEY = 'aura_cart';
const TTL = 7 * 24 * 60 * 60 * 1000; // 7 días

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { settings, prices } = useSettings();
  const { visibleProducts } = useProducts();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [appliedDiscount, setAppliedDiscount] = useState(0);

  // Rehidratar el carrito desde localStorage (con TTL). Guardamos solo
  // code/size/quantity y reconstruimos el precio actual (no congelar precios viejos).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.ts && Date.now() - parsed.ts < TTL && Array.isArray(parsed.items)) {
          const restored: CartItem[] = [];
          for (const it of parsed.items) {
            if (isGiftCard(it)) {
              if (!validateGiftCardAmount(it.amount)) restored.push({ id: crypto.randomUUID(), perfume: GIFT_CARD_PRODUCT, size: 'Digital', price: it.amount, quantity: Math.max(1, Math.min(50, Math.round(Number(it.quantity) || 1))), giftCard: normalizeGiftCardDetails(it.giftCard) });
              continue;
            }
            const perfume = visibleProducts.find((p) => p.code === it.code);
            const price = prices.find((pr) => pr.size === it.size)?.price;
            if (perfume && price) {
              restored.push({ id: `${it.code}-${it.size}-${Date.now()}`, perfume, size: it.size, price, quantity: it.quantity });
            }
          }
          if (restored.length) setCart(restored);
        }
      }
    } catch {
      /* localStorage no disponible */
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persistir en cada cambio (después de hidratar, para no pisar con el estado vacío inicial).
  useEffect(() => {
    if (!hydrated) return;
    try {
      const items = cart.map((i) => ({ code: i.perfume.code, size: i.size, quantity: i.quantity, ...(isGiftCard(i) ? { amount: i.price, giftCard: i.giftCard } : {}) }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ts: Date.now(), items }));
    } catch {
      /* noop */
    }
  }, [cart, hydrated]);

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3000);
  };

  const addToCart = (perfume: Perfume, size: string, quantity = 1) => {
    if (isSoldOut(perfume, size)) { showNotification(`${perfume.name} ${size} no tiene stock por ahora.`); return; }
    const selectedPrice = prices.find((p) => p.size === size)?.price || 0;
    trackEvent('AddToCart', {
      content_name: perfume.name,
      content_ids: [perfume.code],
      content_type: 'product',
      contents: [{ id: perfume.code, quantity, item_price: selectedPrice }],
      value: selectedPrice * quantity,
      currency: 'PYG',
    }, newEventId());
    gaAddToCart(toItem(perfume, selectedPrice, size, quantity));
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.perfume.code === perfume.code && item.size === size);
      if (idx !== -1) {
        return prev.map((item, index) => index === idx ? { ...item, quantity: item.quantity + quantity } : item);
      }
      const newItem: CartItem = {
        id: `${perfume.code}-${size}-${Date.now()}`,
        perfume,
        size,
        price: selectedPrice,
        quantity,
      };
      return [...prev, newItem];
    });
    showNotification(`Se agregó ${perfume.name} al carrito`);
    setIsDrawerOpen(true);
  };

  const addGiftCard = (amount: number, details: GiftCardDetails) => {
    const error = validateGiftCardAmount(amount);
    if (error) { showNotification(error); return; }
    setCart(prev => [...prev, { id: crypto.randomUUID(), perfume: GIFT_CARD_PRODUCT, size: 'Digital', price: amount, quantity: 1, giftCard: normalizeGiftCardDetails(details) }]);
    gaAddToCart(toItem(GIFT_CARD_PRODUCT, amount, 'Digital', 1));
    trackEvent('AddToCart', { content_name: GIFT_CARD_PRODUCT.name, content_ids: [GIFT_CARD_PRODUCT.code], content_type: 'product', value: amount, currency: 'PYG' }, newEventId());
    showNotification('Gift Card agregada al carrito');
    setIsDrawerOpen(true);
  };

  const updateQuantity = (id: string, delta: number) =>
    setCart((prev) =>
      prev.map((item) => (item.id === id ? { ...item, quantity: Math.max(1, Math.min(50, item.quantity + delta)) } : item))
    );

  const removeFromCart = (id: string) => setCart((prev) => prev.filter((item) => item.id !== id));

  /** Vacía el carrito. */
  const clearCart = () => setCart([]);

  const openCart = () => {
    if (cart.length > 0) setIsDrawerOpen(true);
    else showNotification('Tu carrito está vacío. Agregá una fragancia para continuar.');
  };

  const goToCheckout = () => {
    if (cart.length === 0) {
      showNotification('Tu carrito está vacío.');
      return;
    }
    setIsDrawerOpen(false);
    setShowCheckout(true);
  };

  const applyWelcomeDiscount = () => {
    setAppliedDiscount(settings.welcomePercent);
    showNotification('¡Descuento de bienvenida aplicado!');
  };

  const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        cart,
        cartCount,
        addToCart,
        addGiftCard,
        updateQuantity,
        removeFromCart,
        clearCart,
        showCheckout,
        openCart,
        closeCheckout: () => setShowCheckout(false),
        isDrawerOpen,
        openDrawer: () => setIsDrawerOpen(true),
        closeDrawer: () => setIsDrawerOpen(false),
        goToCheckout,
        notification,
        showNotification,
        appliedDiscount,
        applyWelcomeDiscount,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};
