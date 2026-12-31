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

/** Imagen que pone la tienda sola (foto realista del catálogo o imagen compuesta), a diferencia de una foto propia subida desde el panel. */
export const isAutoImage = (url?: string): boolean => !url || /^\/(api\/perfume-art|products\/fotos-v\d+)\//.test(url);

type Named = { name: string; code: string; inspiration?: string };

/** Línea sobre el nombre del perfume. Sin inspiración cargada dice qué es, en vez de dejar «Inspiración» suelta. */
export const inspirationLabel = ({ inspiration }: Pick<Named, 'inspiration'>): string =>
  inspiration?.trim() ? `Inspiración ${inspiration.trim()}` : 'Extrait de Parfum';

/** Texto alternativo de la foto del perfume. */
export const photoAlt = ({ name, code, inspiration }: Named): string =>
  inspiration?.trim() ? `${name} — inspiración ${inspiration.trim()}` : `${name} — Äura ${code}`;
