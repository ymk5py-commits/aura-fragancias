// Pasa a la tienda las fotos realistas ya terminadas y las fotos de las notas (30 dic 2026).
// Uso: node scripts/fotos-catalogo.mjs catalogo.json
//   catalogo.json: [{ code, notes }] del catálogo publicado. Las fotos viven fuera del repo, en videos-redes-2026-12/shared/img-realista.
// Escribe public/products/fotos-v1, public/notas-v1 y src/lib/productPhotos.ts. Si una foto cambia, subir la versión de la carpeta.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { loadArtworkModule } from './artwork-runtime.mjs';

const ORIGEN = path.resolve('../videos-redes-2026-12/shared/img-realista');
if (!existsSync('src/lib/productPhotos.ts')) writeFileSync('src/lib/productPhotos.ts', 'export const PRODUCT_PHOTOS: Readonly<Record<string, string>> = {};\n');
const { productBotanicals } = loadArtworkModule('src/lib/productArtwork.ts');
const { catalogOlfactoryNotes } = loadArtworkModule('src/lib/catalogNotes.ts');
const perfumes = JSON.parse(readFileSync(process.argv[2], 'utf8'));

async function pasar(desde, hacia, ancho, alto, calidad) {
  if (existsSync(hacia) && statSync(hacia).mtimeMs > statSync(desde).mtimeMs) return;
  await sharp(desde).resize(ancho, alto, { fit: 'cover', withoutEnlargement: true }).jpeg({ quality: calidad, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(hacia);
}

mkdirSync('public/products/fotos-v1', { recursive: true });
mkdirSync('public/notas-v1', { recursive: true });
const lista = {};
const pendientes = [];
for (const p of [...perfumes].sort((a, b) => a.code.localeCompare(b.code))) {
  const code = p.code.toUpperCase();
  const foto = path.join(ORIGEN, `${code}.jpg`);
  if (!existsSync(foto)) { console.log('sin foto', code); continue; }
  pendientes.push(pasar(foto, `public/products/fotos-v1/${code}.jpg`, 960, 1200, 84));
  lista[code] = productBotanicals(catalogOlfactoryNotes({ code, notes: p.notes })).join(',');
}
for (const f of readdirSync(path.join(ORIGEN, 'notas')).filter((n) => n.endsWith('.png'))) {
  pendientes.push(pasar(path.join(ORIGEN, 'notas', f), `public/notas-v1/${f.slice(0, -4)}.jpg`, 832, 1040, 80));
}
await Promise.all(pendientes);
writeFileSync('src/lib/productPhotos.ts', `/**
 * Perfumes con foto realista en /products/fotos-v1/<CÓDIGO>.jpg y las notas con las que se hizo cada una.
 * Generado por scripts/fotos-catalogo.mjs: no editar a mano.
 */
export const PRODUCT_PHOTOS: Readonly<Record<string, string>> = {
${Object.entries(lista).map(([c, k]) => `  ${c}: '${k}',`).join('\n')}
};
`);
console.log(Object.keys(lista).length, 'fotos en la lista');
