/**
 * Comprobantes de transferencia: qué archivos entran, qué se guarda y cómo se asocia al pedido.
 * No necesita base ni almacén: usa dobles. Los permisos de la base se prueban en test-supabase.mjs.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import sharp from 'sharp';
import { loadTs } from './lib/load-ts.mjs';

const rules = loadTs('src/lib/receipts.ts');
const files = loadTs('src/lib/server/receiptFile.ts');
const upload = loadTs('src/lib/server/receiptUpload.ts');

const MB = 1024 * 1024;
const picture = (format, extra = (s) => s) => extra(sharp({ create: { width: 300, height: 500, channels: 3, background: '#a08040' } })).toFormat(format).toBuffer();
const rejects = (status) => (error) => error.name === 'Error' && error.status === status && error.message.length > 10;
const post = (body, headers = {}) => new Request('http://localhost/api/receipt', { method: 'POST', body, headers, duplex: 'half' });

/* ------------------------------------------------------------ contenido real */
test('acepta JPG, PNG y WebP y siempre guarda un JPG nuevo', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const clean = await files.cleanReceipt(await picture(format));
    assert.deepEqual([clean.ext, clean.contentType], ['jpg', 'image/jpeg']);
    const meta = await sharp(clean.bytes).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 300, 500]);
  }
});

test('la imagen guardada no conserva la ubicación de la foto ni nada agregado al final', async () => {
  const original = await picture('jpeg', (s) => s.withExif({ IFD0: { Copyright: 'dato-escondido' }, IFD3: { GPSLatitude: '25/1 17/1 0/1' } }));
  assert.ok((await sharp(original).metadata()).exif);
  const clean = await files.cleanReceipt(Buffer.concat([original, Buffer.from('<script>alert(1)</script>')]));
  assert.equal((await sharp(clean.bytes).metadata()).exif, undefined);
  assert.equal(clean.bytes.includes('dato-escondido') || clean.bytes.includes('<script>'), false);
});

test('endereza la foto del celular y achica las gigantes sin romper las capturas largas', async () => {
  const girada = await files.cleanReceipt(await picture('jpeg', (s) => s.withMetadata({ orientation: 6 })));
  const g = await sharp(girada.bytes).metadata();
  assert.deepEqual([g.width, g.height], [500, 300]);
  const larga = await sharp({ create: { width: 1080, height: 5400, channels: 3, background: '#fff' } }).png().toBuffer();
  const l = await sharp((await files.cleanReceipt(larga)).bytes).metadata();
  assert.deepEqual([l.width, l.height], [1080, 5400]);
  const grande = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  assert.equal((await sharp((await files.cleanReceipt(grande)).bytes).metadata()).width, 2400);
});

test('rechaza lo que no es foto ni PDF aunque diga serlo', async () => {
  const falsos = {
    html: '<!doctype html><script>alert(1)</script>', svg: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
    exe: 'MZ\x90\x00', zip: 'PK\x03\x04', gif: 'GIF89a', texto: 'hola', heic: '\x00\x00\x00\x18ftypheic',
  };
  for (const [name, body] of Object.entries(falsos)) await assert.rejects(files.cleanReceipt(Buffer.from(body, 'latin1')), rejects(415), name);
});

test('rechaza imágenes rotas y las que se inflan hasta ocupar demasiada memoria', async () => {
  const jpg = await picture('jpeg');
  await assert.rejects(files.cleanReceipt(jpg.subarray(0, 200)), rejects(415));
  await assert.rejects(files.cleanReceipt(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, 7)])), rejects(415));
  const bomba = await sharp({ create: { width: 12000, height: 12000, channels: 3, background: '#fff' } }).png({ compressionLevel: 9 }).toBuffer();
  assert.ok(bomba.length < 5 * MB);
  await assert.rejects(files.cleanReceipt(bomba), rejects(415));
});

/* ------------------------------------------------------------ PDF */
async function pdf(change = () => {}, options = { useObjectStreams: true }) {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]).drawText('Transferencia realizada');
  await change(doc);
  return Buffer.from(await doc.save(options));
}

test('acepta un PDF común, con o sin objetos comprimidos, y lo guarda igual', async () => {
  for (const useObjectStreams of [true, false]) {
    const bytes = await pdf(undefined, { useObjectStreams });
    assert.equal(bytes.includes('/ObjStm'), useObjectStreams);
    const clean = await files.cleanReceipt(bytes);
    assert.deepEqual([clean.ext, clean.contentType, clean.bytes.equals(bytes)], ['pdf', 'application/pdf', true]);
  }
});

test('rechaza PDF con código, archivos adjuntos o acciones, a la vista o comprimidos', async () => {
  const malos = {
    codigo: (doc) => doc.addJavaScript('x', 'app.alert(1)'),
    adjunto: (doc) => doc.attach(Buffer.from('MZ'), 'factura.exe', {}),
    abrirPrograma: (doc) => doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ S: 'Launch', F: PDFString.of('cmd.exe') })),
  };
  for (const [name, change] of Object.entries(malos)) {
    for (const useObjectStreams of [true, false]) {
      await assert.rejects(pdf(change, { useObjectStreams }).then(files.cleanReceipt), rejects(415), `${name} comprimido=${useObjectStreams}`);
    }
  }
});

test('rechaza PDF con contraseña, nombres disfrazados o bloques que no se pueden revisar', async () => {
  const body = (text) => Buffer.from(`%PDF-1.7\n${text}\n%%EOF`, 'latin1');
  const block = (data, filter = '/Filter /FlateDecode') => Buffer.concat([
    Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Type /ObjStm ${filter} /N 1 /First 4 >>\nstream\n`), data, Buffer.from('\nendstream\nendobj\n%%EOF'),
  ]);
  const code = Buffer.from('2 0 << /S /JavaScript /JS (app.alert(1)) >>');
  const bad = {
    contrasena: body('trailer << /Encrypt 5 0 R >>'),
    disfrazado: body('1 0 obj << /S /Java#53cript >> endobj'),
    comprimido: block(deflateSync(code)),
    comprimidoYDisfrazado: block(deflateSync(Buffer.from('2 0 << /S /J#61vaScript >>'))),
    sinComprimir: block(code, ''),
    otraCompresion: block(code, '/Filter /LZWDecode'),
    danado: block(Buffer.from('esto no es zlib')),
    bomba: block(deflateSync(Buffer.alloc(40 * MB))),
    encabezadoEscondido: Buffer.concat([body('1 0 obj << /Type /ObjStm /Filter /FlateDecode >> % obj'), Buffer.from('\nstream\n'), deflateSync(code)]),
  };
  for (const [name, bytes] of Object.entries(bad)) await assert.rejects(files.cleanReceipt(bytes), rejects(415), name);
  await files.cleanReceipt(block(deflateSync(Buffer.from('2 0 << /Type /Page >>'))));
});

test('un PDF armado para trabar la revisión se corta rápido', async () => {
  const started = Date.now();
  await assert.rejects(files.cleanReceipt(Buffer.from('%PDF-1.7\n/ObjStm obj ' + 'stream\n'.repeat(700_000), 'latin1')), rejects(415));
  assert.ok(Date.now() - started < 2000);
});

/* ------------------------------------------------------------ tamaño */
test('corta al pasar los 5 MB sin leer el resto, aunque el navegador mienta sobre el tamaño', async () => {
  assert.equal((await files.readReceiptBody(post(Buffer.alloc(5 * MB)))).length, 5 * MB);
  await assert.rejects(files.readReceiptBody(post(Buffer.alloc(10), { 'content-length': String(6 * MB) })), rejects(413));
  let sent = 0;
  const endless = new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(MB)); } });
  await assert.rejects(files.readReceiptBody(post(endless)), rejects(413));
  assert.ok(sent <= 8, `leyó ${sent} MB`);
  await assert.rejects(files.readReceiptBody(post(Buffer.alloc(0))), rejects(400));
});

test('el navegador avisa antes de mandar: formatos, vacío y tamaño', () => {
  const check = (type, size = 1000) => rules.validateReceipt({ type, size });
  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', '']) assert.equal(check(type), null, type);
  for (const type of ['image/svg+xml', 'image/heic', 'text/html', 'image/gif']) assert.match(check(type), /formato/, type);
  assert.match(check('image/jpeg', 0), /vacío/);
  assert.match(check('image/jpeg', 5 * MB + 1), /5 MB/);
  assert.equal(rules.RECEIPT_ACCEPT.includes('*'), false);
});

/* ------------------------------------------------------------ asociar al pedido */
const ORDER = 'a'.repeat(32);
function fakes({ waiting = true, saves = true, putFails = false } = {}) {
  const log = [];
  return {
    log,
    db: { query: async (sql, params) => { log.push([sql.trim().split(' ')[0], ...params]); return { rows: (sql.startsWith('update') ? saves : waiting) ? [{}] : [] }; } },
    store: {
      put: async (path, file) => { if (putFails) throw new Error('sin almacén'); log.push(['put', path, file.contentType]); },
      remove: async (path) => { log.push(['remove', path]); },
    },
  };
}

test('guarda el archivo con un nombre que elige el servidor y anota esa ruta en el pedido', async () => {
  const f = fakes();
  await upload.attachReceipt(post(await picture('png')), ORDER, f.db, f.store);
  const [put, update] = f.log;
  assert.match(put[1], new RegExp(`^${ORDER}/[a-f0-9-]{36}\\.jpg$`));
  assert.deepEqual([put[0], put[2]], ['put', 'image/jpeg']);
  assert.deepEqual(update, ['update', ORDER, put[1]]);
});

test('sin un pedido que lo espere no se recibe nada', async () => {
  const f = fakes({ waiting: false });
  await assert.rejects(upload.requireWaitingOrder(ORDER, f.db), rejects(404));
  for (const id of ['', 'x', 'A'.repeat(32), `${ORDER}/..`, "' or 1=1"]) await assert.rejects(upload.requireWaitingOrder(id, f.db), rejects(400), id);
  assert.equal(f.log.length, 1); // los inválidos ni llegan a la base
  await upload.requireWaitingOrder(ORDER, fakes().db);
});

test('un archivo rechazado nunca llega al almacén', async () => {
  const f = fakes();
  await assert.rejects(upload.attachReceipt(post(Buffer.from('<html>')), ORDER, f.db, f.store), rejects(415));
  assert.deepEqual(f.log, []);
});

test('si el pedido ya tiene comprobante, el segundo se borra; si falla el almacén, el pedido no cambia', async () => {
  const dup = fakes({ saves: false });
  await assert.rejects(upload.attachReceipt(post(await picture('jpeg')), ORDER, dup.db, dup.store), rejects(409));
  assert.deepEqual([dup.log[2][0], dup.log[2][1]], ['remove', dup.log[0][1]]);
  const down = fakes({ putFails: true });
  await assert.rejects(upload.attachReceipt(post(await picture('jpeg')), ORDER, down.db, down.store), /sin almacén/);
  assert.deepEqual(down.log, []);
});

/* ------------------------------------------------------------ panel */
test('el panel abre los comprobantes viejos y nunca una dirección ajena', () => {
  const base = 'https://db.ejemplo.test';
  const old = 'AURA-ABC-1234567890-0123456789abcdef0123456789abcdef-foto.jpg';
  const path = (order) => rules.receiptPathOf(order, base);
  assert.equal(path({ receiptPath: `${ORDER}/1.jpg` }), `${ORDER}/1.jpg`);
  assert.equal(path({ receiptUrl: `${base}/storage/v1/object/public/comprobantes/${old}` }), old);
  for (const receiptUrl of [
    undefined, '', 'javascript:alert(1)', `https://ajeno.test/storage/v1/object/public/comprobantes/${old}`,
    `${base}/storage/v1/object/public/products/${old}`, `${base}/storage/v1/object/public/comprobantes/../../x/${old}`,
    `${base}/storage/v1/object/public/comprobantes/%2e%2e%2f${old}`, `${base}.ajeno.test/storage/v1/object/public/comprobantes/${old}`,
  ]) assert.equal(path({ receiptUrl }), null, receiptUrl);
  assert.equal(rules.receiptPathOf({ receiptUrl: `${base}/x` }, undefined), null);
  assert.deepEqual([rules.isPdfReceipt('a/b.pdf'), rules.isPdfReceipt('a/b.PDF'), rules.isPdfReceipt('a/b.jpg')], [true, true, false]);
});
