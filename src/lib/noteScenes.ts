import type { Perfume } from '../types';
import { catalogOlfactoryNotes } from './catalogNotes';
import { BOTANICAL_KEYS, BOTANICAL_RULES } from './productArtwork';

/**
 * Cómo se ve cada nota en la ficha: su nombre bien escrito y la foto del ingrediente real.
 * Las reglas de la foto de producto (BOTANICAL_RULES) valen también acá; estas otras son notas que
 * aparecen en el catálogo y que esa composición no dibuja.
 */
const EXTRA_RULES: readonly (readonly [string, RegExp])[] = [
  ['ambar-gris', /ambar gris|ambroxan|ambrozan/],
  ['oud', /\boud\b/],
  ['sandalo', /sandalo/],
  ['cedro', /cedro/],
  ['azafran', /a[zs]afran/],
  ['nuez-moscada', /nuez moscada/],
  ['almendra', /almendra/],
  ['violeta', /violeta/],
  ['frangipani', /frangipani/],
  ['sandia', /sandia/],
  ['fresa', /fresa|frutilla/],
  ['loto', /loto/],
  ['lichi', /lichi/],
  ['lima', /^lima$/],
  ['castana', /castana/],
  ['chocolate', /chocolate|cacao/],
  ['mirto', /mirto/],
  ['cipres', /cipres/],
  ['pino', /abeto/],
  ['jacinto', /jacinto/],
  ['clavel', /clavel/],
  ['ylang', /ylang/],
  ['albahaca', /albahaca/],
  ['yuzu', /yuzu/],
  ['gardenia', /gardenia/],
  ['azucena', /azucena|^lirio canela$/],
  ['trufa', /trufa/],
  ['toronja', /pomelo/],
  ['papiro', /papiro/],
  ['datura', /datura/],
  ['miel', /cera de abeja/],
  ['benjui', /ladano/],
  ['frutos-rojos', /zarzamora|bayas silvestres/],
];
// Las cuatro primeras van antes que las de la foto: allí el ámbar gris no existe y las maderas comparten un solo dibujo.
const RULES = [...EXTRA_RULES.slice(0, 4), ...BOTANICAL_RULES, ...EXTRA_RULES.slice(4)];
const CUTOUTS = new Set<string>(BOTANICAL_KEYS);
export const NOTE_IMAGES: readonly string[] = Array.from(new Set(RULES.map(([key]) => key)));

const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Notas cargadas con errores de tipeo: solo cambia cómo se leen en la tienda, no el dato del panel.
const SPELLING: Readonly<Record<string, string>> = {
  'cahmpagne rose': 'champagne rosé', amizcle: 'almizcle', bergamonta: 'bergamota', cardomomo: 'cardamomo', madarina: 'mandarina',
  toronjo: 'toronja', insienso: 'incienso', asafran: 'azafrán', 'flor de azhaar': 'flor de azahar', ambarwood: 'amberwood', ambrozan: 'ambroxan',
  'fambrueza nega': 'frambuesa negra', franmbuesa: 'frambuesa', 'manzana v': 'manzana verde', 'nota marinas': 'notas marinas',
  'notas verde': 'notas verdes', 'nota acuatica': 'notas acuáticas', 'vainilla de magadascar': 'vainilla de Madagascar',
};
const ACCENTS: Readonly<Record<string, string>> = {
  limon: 'limón', jazmin: 'jazmín', peonia: 'peonía', pachuli: 'pachulí', sandalo: 'sándalo', cipres: 'ciprés', melon: 'melón', azafran: 'azafrán',
  maracuya: 'maracuyá', te: 'té', ambar: 'ámbar', cafe: 'café', anis: 'anís', benjui: 'benjuí', sandia: 'sandía', ladano: 'ládano', orquidea: 'orquídea',
  praline: 'praliné', tofe: 'tofe', toffee: 'toffee', amalfi: 'Amalfi', calabria: 'Calabria', madagascar: 'Madagascar', sichuan: 'Sichuan',
};

function readable(note: string): string {
  const text = SPELLING[plain(note)] || note.toLowerCase().replace(/\s+/g, ' ').trim().split(' ').map((word) => ACCENTS[plain(word)] || word).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface NoteScene {
  label: string;
  /** Foto del ingrediente. Null si todavía no hay una: se nombra la nota, no se inventa el ingrediente. */
  image: string | null;
  /** El mismo ingrediente recortado, para las piezas que cruzan en primer plano. */
  piece: string | null;
}

export function noteScene(note: string): NoteScene {
  const value = plain(note);
  const key = RULES.find(([, pattern]) => pattern.test(value))?.[0];
  return {
    label: readable(note),
    image: key ? `/notas-v1/${key}.jpg` : null,
    piece: key ? (CUTOUTS.has(key) ? `/products/botanico-v3/_assets/${key}.png` : ['oud', 'sandalo', 'cedro'].includes(key) ? '/products/botanico-v3/_assets/madera.png' : null) : null,
  };
}

/** Notas de un perfume, sin repetir, en el orden del catálogo. Dos notas distintas pueden compartir foto. */
export function noteScenes(product: Pick<Perfume, 'code' | 'notes'>): NoteScene[] {
  const seen = new Set<string>();
  return catalogOlfactoryNotes(product).filter((note) => note.trim()).map(noteScene).filter(({ label }) => !seen.has(label) && seen.add(label));
}
