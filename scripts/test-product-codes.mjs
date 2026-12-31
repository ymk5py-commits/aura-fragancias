import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function load(file, imports = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInThisContext(`(function(exports, require) { ${js}\n })`)(exports, name => { assert.ok(name in imports, name); return imports[name]; });
  return exports;
}
const codes = load('../src/lib/productCodes.ts');
const catalogNotes = load('../src/lib/catalogNotes.ts');
const artwork = load('../src/lib/productArtwork.ts', { './catalogNotes': catalogNotes, './productPhotos': { PRODUCT_PHOTOS: {} } });

test('el código nuevo sigue al género y continúa desde el mayor que ya existe', () => {
  const existing = ['CC251', 'CC017', 'DD202', 'DD015', 'UU019'];
  assert.equal(codes.nextProductCode('Man', existing), 'CC252');
  assert.equal(codes.nextProductCode('Woman', existing), 'DD203');
  assert.equal(codes.nextProductCode('Unisex', existing), 'UU020');
});

test('sin productos arranca en 001 y no se deja engañar por códigos de otro formato', () => {
  assert.equal(codes.nextProductCode('Man', []), 'CC001');
  assert.equal(codes.nextProductCode('Woman', ['CC251', 'UU019']), 'DD001');
  assert.equal(codes.nextProductCode('Man', ['CCX99', 'CC', 'cc010', ' CC012 ', '', 'GIFT-CARD']), 'CC013');
  assert.equal(codes.nextProductCode('Man', ['CC999']), 'CC1000');
});

test('un código automático nunca coincide con uno existente', () => {
  const existing = ['CC251'];
  const next = codes.nextProductCode('Man', existing);
  assert.ok(!existing.includes(next));
  assert.equal(codes.nextProductCode('Man', [...existing, next]), 'CC253');
});

test('un código automático siempre tiene imagen automática, con las notas escritas', () => {
  for (const gender of ['Man', 'Woman', 'Unisex']) {
    const code = codes.nextProductCode(gender, []);
    assert.ok(codes.isArtworkCode(code), code);
    const url = artwork.productArtworkUrl({ code, notes: ['VAINILLA', 'ROSA'], imageUrl: '' });
    assert.ok(url.startsWith(`/api/perfume-art/${code}?v=4`), url);
    assert.ok(url.includes('vainilla') && url.includes('rosa'), url);
  }
  // Sin notas igual hay imagen: frasco, código y agua.
  assert.ok(artwork.productArtworkUrl({ code: 'CC252', notes: [], imageUrl: '' }).startsWith('/api/perfume-art/CC252?v=4'));
});

test('solo la URL del compositor cuenta como imagen automática; una foto propia no se pisa', () => {
  assert.equal(codes.isAutoImage(''), true);
  assert.equal(codes.isAutoImage(undefined), true);
  assert.equal(codes.isAutoImage('/api/perfume-art/CC252?v=4&notes='), true);
  assert.equal(codes.isAutoImage('https://res.cloudinary.com/aura/image/upload/foto.jpg'), false);
  assert.equal(codes.isAutoImage('https://firebasestorage.googleapis.com/v0/b/x/o/products%2Ffoto.jpg'), false);
});

test('un código fuera del formato no tiene imagen automática', () => {
  assert.equal(codes.isArtworkCode('ABC1'), false);
  assert.equal(codes.isArtworkCode('CC12'), false);
  assert.equal(artwork.productArtworkUrl({ code: 'ABC1', notes: [], imageUrl: '' }), '');
});

test('sin inspiración cargada no queda la palabra «Inspiración» suelta', () => {
  assert.equal(codes.inspirationLabel({ inspiration: 'Azzaro' }), 'Inspiración Azzaro');
  assert.equal(codes.inspirationLabel({ inspiration: '  ' }), 'Extrait de Parfum');
  assert.equal(codes.photoAlt({ name: 'CANDY', code: 'DD044', inspiration: 'PRADA' }), 'CANDY — inspiración PRADA');
  assert.equal(codes.photoAlt({ name: 'Fame In Love', code: 'DD214', inspiration: '' }), 'Fame In Love — Äura DD214');
});
