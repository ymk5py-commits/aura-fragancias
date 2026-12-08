// Genera los íconos de la app instalable (PWA) desde public/brand/aura-icon.svg.
// Uso: node scripts/generate-pwa-icons.mjs  (vuelve a escribir public/icons/*.png)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const svg = readFileSync(new URL('../public/brand/aura-icon.svg', import.meta.url), 'utf8');
const glyph = svg.replace(/^.*?<g /s, '<g ').replace(/<\/svg>\s*$/, '');
const out = (name) => fileURLToPath(new URL(`../public/icons/${name}`, import.meta.url));

// «any»: el ícono de marca tal cual (esquinas redondeadas).
for (const size of [192, 512]) await sharp(Buffer.from(svg)).resize(size, size).png().toFile(out(`icon-${size}.png`));

// «maskable»: fondo a sangre y la Ä dentro de la zona segura (80 % central), para que Android la recorte sin cortar la letra.
const maskable = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${fill}"/><g transform="translate(256 262) scale(0.72) translate(-256 -258)">${glyph}</g></svg>`;
await sharp(Buffer.from(maskable('#580c17'))).resize(512, 512).png().toFile(out('icon-maskable-512.png'));

// Panel: misma letra sobre la tinta del encabezado del panel, para distinguirla de la tienda en el celular.
const panel = maskable('#211719');
await sharp(Buffer.from(panel)).resize(512, 512).png().toFile(out('panel-maskable-512.png'));
await sharp(Buffer.from(panel.replace('<rect width="512" height="512"', '<rect width="512" height="512" rx="92"'))).resize(192, 192).png().toFile(out('panel-192.png'));
await sharp(Buffer.from(panel.replace('<rect width="512" height="512"', '<rect width="512" height="512" rx="92"'))).resize(512, 512).png().toFile(out('panel-512.png'));
await sharp(Buffer.from(panel)).resize(180, 180).png().toFile(out('panel-apple-touch.png'));
console.log('Íconos listos en public/icons');
