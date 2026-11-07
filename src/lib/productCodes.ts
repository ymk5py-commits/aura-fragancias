import type { Gender } from '../types';

/** Los códigos con este formato tienen imagen automática (ver productArtwork.ts). */
export const ARTWORK_CODE = /^(CC|DD|UU)\d{3,6}$/i;

export const isArtworkCode = (code: string): boolean => ARTWORK_CODE.test((code || '').trim());

/** Prefijo del código según el género del catálogo: CC hombre, DD mujer, UU unisex. */
export const CODE_PREFIX: Record<Gender, 'CC' | 'DD' | 'UU'> = { Man: 'CC', Woman: 'DD', Unisex: 'UU' };

/** Siguiente código libre para ese género (CC252, DD203, UU020…). */
export function nextProductCode(gender: Gender, existingCodes: readonly string[]): string {
  const prefix = CODE_PREFIX[gender];
  const pattern = new RegExp(`^${prefix}(\\d{3,6})$`, 'i');
  let max = 0;
  for (const code of existingCodes) {
    const match = pattern.exec((code || '').trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/** La imagen automática se guarda como la URL del compositor; las fotos propias, no. */
export const isAutoImage = (url?: string): boolean => !url || url.startsWith('/api/perfume-art/');
