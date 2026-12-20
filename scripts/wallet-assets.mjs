// Genera las imágenes de los pases de Apple Wallet en public/wallet/ a partir de la marca.
// Correr una vez (o si cambia la marca): node scripts/wallet-assets.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';

const OUT = 'public/wallet';
mkdirSync(OUT, { recursive: true });
const WINE = '#580c17';
const GOLD = '#c4a275';
const IVORY = '#f8f5f0';
const GOAL = 6;
const icon = readFileSync('public/brand/aura-icon.svg');
const wordmark = readFileSync('public/brand/aura-wordmark-white.svg');

async function png(input, width, height, file, fit = 'contain') {
  await sharp(input, { density: 600 }).resize(width, height, { fit, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(`${OUT}/${file}`);
}

/** Franja con los 6 sellos: llenos los ganados, vacíos los que faltan. */
function strip(filled) {
  const w = 375, h = 123, r = 19, gap = (w - 2 * 24) / GOAL;
  const dots = Array.from({ length: GOAL }, (_, i) => {
    const cx = 24 + gap * i + gap / 2;
    return i < filled
      ? `<circle cx="${cx}" cy="${h / 2}" r="${r}" fill="${GOLD}"/><text x="${cx}" y="${h / 2 + 7}" text-anchor="middle" font-family="Georgia, serif" font-size="20" fill="${WINE}">Ä</text>`
      : `<circle cx="${cx}" cy="${h / 2}" r="${r - 1}" fill="none" stroke="${GOLD}" stroke-width="2" stroke-dasharray="4 4"/>`;
  }).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${WINE}"/><rect y="${h - 1}" width="${w}" height="1" fill="${IVORY}" opacity="0.15"/>${dots}</svg>`);
}

for (const [scale, suffix] of [[1, ''], [2, '@2x'], [3, '@3x']]) {
  await png(icon, 29 * scale, 29 * scale, `icon${suffix}.png`);
  await png(wordmark, 160 * scale, 50 * scale, `logo${suffix}.png`);
  for (let n = 0; n < GOAL; n++) await png(strip(n), 375 * scale, 123 * scale, `strip-${n}${suffix}.png`, 'fill');
}
console.log('Imágenes de la billetera listas en', OUT);
