import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function load(file) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInThisContext(`(function(exports, require) { ${js}\n })`)(exports, () => assert.fail('sin imports'));
  return exports;
}
const { safeJsonLd } = load('../src/lib/jsonLd.ts');

test('un dato con </script> no puede cerrar la etiqueta y el JSON sigue siendo el mismo', () => {
  const dato = { name: '</script><script>alert(1)</script>', desc: '<!-- x -->', ok: 'Äura & Co' };
  const texto = safeJsonLd(dato);
  assert.ok(!texto.includes('<'), texto);
  assert.deepEqual(JSON.parse(texto), dato);
});

test('arreglos, números y valores vacíos también salen como JSON válido', () => {
  for (const dato of [[1, 'a<b'], [], { a: null }, 'x<y', 5]) assert.deepEqual(JSON.parse(safeJsonLd(dato)), dato);
});

test('todo application/ld+json del sitio pasa por safeJsonLd', () => {
  const src = fileURLToPath(new URL('../src', import.meta.url));
  const archivos = [];
  const recorrer = (dir) => {
    for (const nombre of readdirSync(dir)) {
      const ruta = join(dir, nombre);
      if (statSync(ruta).isDirectory()) recorrer(ruta);
      else if (/\.tsx?$/.test(nombre)) archivos.push(ruta);
    }
  };
  recorrer(src);
  // El propio ayudante nombra el tipo en su comentario: no es un uso.
  const conLd = archivos.filter((ruta) => !ruta.endsWith(join('lib', 'jsonLd.ts')) && readFileSync(ruta, 'utf8').includes('application/ld+json'));
  assert.ok(conLd.length >= 7, `se esperaban al menos 7 archivos con JSON-LD y hay ${conLd.length}`);
  for (const ruta of conLd) {
    const texto = readFileSync(ruta, 'utf8');
    const usos = [...texto.matchAll(/__html:\s*([^}]*)\}\}/g)].map((m) => m[1]);
    assert.ok(usos.length > 0, ruta);
    for (const uso of usos) assert.ok(uso.trim().startsWith('safeJsonLd('), `${ruta}: __html sin safeJsonLd → ${uso}`);
  }
});
