/**
 * Fotos realistas del catálogo y notas con imagen.
 *
 * Corre con: npm run test:photos
 *
 * La foto de un perfume muestra ingredientes: solo vale mientras sus notas sean las de la foto. Si alguien
 * cambia las notas en el panel, la tienda vuelve sola a la imagen compuesta, que sí se dibuja con las notas nuevas.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import test from 'node:test';
import sharp from 'sharp';
import { loadArtworkModule } from './artwork-runtime.mjs';

const art = loadArtworkModule('src/lib/productArtwork.ts');
const { PRODUCT_PHOTOS } = loadArtworkModule('src/lib/productPhotos.ts');
const { noteScene, noteScenes, NOTE_IMAGES } = loadArtworkModule('src/lib/noteScenes.ts');
const { isAutoImage } = loadArtworkModule('src/lib/productCodes.ts');

test('un perfume con foto la usa en toda la tienda', () => {
  // CC009: bergamota, anís y cuero.
  assert.equal(art.productArtworkUrl({ code: 'CC009', notes: ['BERGAMOTA', 'ANIS ESTRELLADO', 'CUERO'], imageUrl: '' }), '/products/fotos-v1/CC009.jpg');
  assert.equal(art.productArtworkUrl({ code: 'cc009', notes: ['BERGAMOTA', 'ANIS ESTRELLADO', 'CUERO'], imageUrl: '' }), '/products/fotos-v1/CC009.jpg');
});

test('si cambian las notas, la foto deja de valer y vuelve la imagen compuesta con las notas nuevas', () => {
  const url = art.productArtworkUrl({ code: 'CC009', notes: ['COCO'], imageUrl: '' });
  assert.match(url, /^\/api\/perfume-art\/CC009\?/);
  assert.match(url, /notes=coco/);
});

test('un perfume nuevo, sin foto, conserva la imagen automática', () => {
  assert.match(art.productArtworkUrl({ code: 'UU9999', notes: ['COCO'], imageUrl: '' }), /^\/api\/perfume-art\/UU9999\?/);
});

test('la foto cuenta como imagen automática en el panel: no se confunde con una foto propia', () => {
  assert.equal(isAutoImage('/products/fotos-v1/CC009.jpg'), true);
  assert.equal(isAutoImage('https://res.cloudinary.com/aura/image/upload/foto.jpg'), false);
});

test('cada foto de la lista existe, es JPG de 960 × 1200 y no sobra ninguna', async () => {
  const codes = Object.keys(PRODUCT_PHOTOS).sort();
  assert.ok(codes.length > 0);
  assert.deepEqual(readdirSync('public/products/fotos-v1').filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)).sort(), codes);
  await Promise.all(codes.map(async (code) => {
    const { format, width, height } = await sharp(`public/products/fotos-v1/${code}.jpg`).metadata();
    assert.deepEqual([format, width, height], ['jpeg', 960, 1200], code);
  }));
});

test('las notas se muestran bien escritas, aunque en el panel estén en mayúsculas o con errores', () => {
  assert.equal(noteScene('BERGAMOTA').label, 'Bergamota');
  assert.equal(noteScene('LIMON').label, 'Limón');
  assert.equal(noteScene('CAHMPAGNE ROSE').label, 'Champagne rosé');
  assert.equal(noteScene('AMIZCLE').label, 'Almizcle');
  assert.equal(noteScene('ORIENTAL  VAINILLA').label, 'Oriental vainilla');
  assert.equal(noteScene('NOTA NUEVA').label, 'Nota nueva');
});

test('cada nota lleva la foto de su ingrediente; pimienta rosa no es una rosa', () => {
  assert.equal(noteScene('ROSA TURCA').image, '/notas-v1/rosa.jpg');
  assert.equal(noteScene('PIMIENTA ROSA').image, '/notas-v1/pimienta-rosa.jpg');
  assert.equal(noteScene('AZAFRAN').image, '/notas-v1/azafran.jpg');
  assert.equal(noteScene('ASAFRAN').image, '/notas-v1/azafran.jpg');
  assert.equal(noteScene('FLOR DE DURAZNO').image, '/notas-v1/flor-durazno.jpg');
  // Sin foto conocida: se nombra la nota, no se inventa un ingrediente.
  assert.equal(noteScene('ACORDE SECRETO').image, null);
});

test('una nota repetida se muestra una vez; dos notas distintas se nombran las dos aunque compartan foto', () => {
  const labels = (notes) => noteScenes({ code: 'CC196', notes }).map((s) => s.label);
  assert.deepEqual(labels(['BERGAMOTA', 'BERGAMONTA', ' ', 'TORONJA', 'BERGAMOTA']), ['Bergamota', 'Toronja']);
  assert.deepEqual(labels(['CEREZA NEGRA', 'LICOR DE CEREZA']), ['Cereza negra', 'Licor de cereza']);
});

test('sándalo, cedro y oud tienen cada uno su madera; ámbar gris no es la resina ámbar', () => {
  assert.deepEqual(['SANDALO', 'CEDRO', 'MADERA DE OUD', 'NOTAS AMADERADAS', 'AMBAR GRIS', 'ÁMBAR'].map((n) => noteScene(n).image), ['sandalo', 'cedro', 'oud', 'madera', 'ambar-gris', 'ambar'].map((k) => `/notas-v1/${k}.jpg`));
});

test('la pieza de primer plano es el recorte del mismo ingrediente y existe', () => {
  assert.equal(noteScene('BERGAMOTA').piece, '/products/botanico-v3/_assets/bergamota.png');
  assert.equal(noteScene('AZAFRAN').piece, null);
  for (const note of ['SANDALO', 'VAINILLA', 'TORONJO', 'NOTAS MARINAS']) assert.ok(existsSync(`public${noteScene(note).piece}`), note);
});

test('todas las imágenes de notas que nombra el código existen', () => {
  for (const key of NOTE_IMAGES) assert.ok(existsSync(`public/notas-v1/${key}.jpg`), key);
});
