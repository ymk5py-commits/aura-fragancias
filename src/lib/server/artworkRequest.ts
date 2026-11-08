import { BOTANICAL_KEYS, productBotanicals, type BotanicalKey } from '../productArtwork';
import { catalogOlfactoryNotes } from '../catalogNotes';
import type { Perfume } from '../../types';

export type ArtworkStyle = 'classic' | 'expressive';

export interface ArtworkParams {
  code: string;
  keys: BotanicalKey[];
  version: '1' | '2' | '3' | '4';
  view: '' | 'cutout';
  style: ArtworkStyle;
}

/** Notas pedidas en la URL: hasta 3, sin repetir y solo de la lista conocida. */
function parseNotes(value: string | null): BotanicalKey[] | null {
  if (!value) return [];
  const keys = value.split(',');
  if (keys.length > 3 || new Set(keys).size !== keys.length || keys.some((key) => !BOTANICAL_KEYS.includes(key))) return null;
  return keys as BotanicalKey[];
}

/** Revisión barata de la petición (sin consultar el catálogo). null = mal formada. */
export function parseArtworkParams(input: { code: string; notes: string | null; version: string | null; view: string | null }): ArtworkParams | null {
  const keys = parseNotes(input.notes);
  const version = input.version || '';
  const view = input.view || '';
  if (!/^(CC|DD|UU)\d{3,6}$/.test(input.code) || !keys || !['1', '2', '3', '4'].includes(version) || !['', 'cutout'].includes(view)) return null;
  return { code: input.code, keys, version: version as ArtworkParams['version'], view: view as ArtworkParams['view'], style: version === '4' ? 'expressive' : 'classic' };
}

export type CatalogArtwork =
  | { kind: 'render'; params: ArtworkParams }
  | { kind: 'redirect'; location: string } // el mismo recurso, con las notas reales del catálogo
  | { kind: 'notfound' }; // un código que no está en el catálogo

/**
 * La ruta pública solo dibuja perfumes del catálogo y con sus notas reales. Así las URLs posibles son
 * unas pocas centenas y no infinitas: cada render cuesta CPU, y las URLs nuevas se pagan una a una.
 */
export function resolveCatalogArtwork(params: ArtworkParams, products: readonly Pick<Perfume, 'code' | 'notes'>[]): CatalogArtwork {
  const product = products.find((p) => p.code.toUpperCase() === params.code);
  if (!product) return { kind: 'notfound' };
  const canonical = productBotanicals(catalogOlfactoryNotes({ code: params.code, notes: product.notes })).join(',');
  if (params.keys.join(',') !== canonical) {
    const query = new URLSearchParams({ v: params.version, notes: canonical });
    if (params.view) query.set('view', params.view);
    return { kind: 'redirect', location: `/api/perfume-art/${encodeURIComponent(params.code)}?${query}` };
  }
  return { kind: 'render', params };
}
