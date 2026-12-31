// Revisión de los comprobantes que suben los visitantes. Nada se guarda sin pasar por acá:
//  - se mira el contenido, no el nombre ni el tipo que declara el navegador;
//  - las imágenes se dibujan de nuevo como JPG, así no queda nada escondido (código, ubicación de la foto);
//  - los PDF con código, archivos adjuntos o contraseña se rechazan. Esto NO es un antivirus.
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { MAX_RECEIPT_BYTES } from '../receipts';

export class ReceiptError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface CleanReceipt {
  bytes: Buffer;
  ext: 'jpg' | 'pdf';
  contentType: 'image/jpeg' | 'application/pdf';
}

// Solo el motivo: cuando llega la respuesta el pedido ya está guardado, así que no se invita a reintentar (lo duplicaría).
const TOO_BIG = 'El archivo supera los 5 MB.';
const BAD_TYPE = 'Ese archivo no es una foto ni un PDF.';
const BAD_IMAGE = 'No pudimos leer la imagen.';
const BAD_PDF = 'No pudimos revisar ese PDF.';

/** Lee el cuerpo y corta apenas supera el tope, sin esperar a que llegue entero. */
export async function readReceiptBody(request: Request, max = MAX_RECEIPT_BYTES): Promise<Buffer> {
  if (Number(request.headers.get('content-length')) > max) throw new ReceiptError(TOO_BIG, 413);
  const reader = request.body?.getReader();
  if (!reader) throw new ReceiptError('El archivo está vacío.', 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new ReceiptError(TOO_BIG, 413);
    }
    chunks.push(value);
  }
  if (!size) throw new ReceiptError('El archivo está vacío.', 400);
  return Buffer.concat(chunks, size);
}

export type ReceiptKind = 'jpeg' | 'png' | 'webp' | 'pdf';

/** Tipo real según los primeros bytes, o null si no es ninguno de los aceptados. */
export function receiptKind(bytes: Buffer): ReceiptKind | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (bytes.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  return null;
}

/** Vuelve a dibujar la imagen: derecha, sin metadatos y con un tamaño razonable (deja legibles las capturas largas). */
async function redrawImage(bytes: Buffer): Promise<Buffer> {
  try {
    return await sharp(bytes, { limitInputPixels: 50_000_000, failOn: 'error' })
      .timeout({ seconds: 15 })
      .rotate()
      .resize({ width: 2400, height: 6000, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw new ReceiptError(BAD_IMAGE, 415);
  }
}

// Lo que un comprobante nunca necesita: código, abrir programas, archivos adjuntos, multimedia, formularios activos.
// Con contraseña (Encrypt) no se puede revisar, así que tampoco pasa.
const PDF_FORBIDDEN = /\/(?:JavaScript|Launch|EmbeddedFiles?|RichMedia|XFA|SubmitForm|ImportData|Encrypt)(?![A-Za-z0-9])/;
const PDF_MAX_STREAMS = 5000;
const PDF_MAX_INFLATED = 30 * 1024 * 1024;

/** En un PDF los nombres se pueden escribir con códigos (/Java#53cript): se pasan a letras antes de buscar. */
const plainNames = (text: string) => text.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** Rechaza el PDF si tiene algo de la lista, a la vista o dentro de los bloques comprimidos donde se guardan objetos. */
export function checkPdf(bytes: Buffer): void {
  const reject = () => { throw new ReceiptError(BAD_PDF, 415); };
  const raw = bytes.toString('latin1'); // un carácter por byte: las posiciones del texto son las del archivo
  const plain = plainNames(raw);
  if (PDF_FORBIDDEN.test(plain)) reject();
  let pending = plain.match(/\/ObjStm(?![A-Za-z0-9])/g)?.length ?? 0; // bloques de objetos que hay que abrir

  let streams = 0;
  let inflated = 0;
  // Cada bloque es "N G obj << ... >> stream": se lee el encabezado para saber si guarda objetos.
  for (const match of raw.matchAll(/(?<!end)stream(?:\r\n|\n|\r)/g)) {
    if (!pending) return;
    if (++streams > PDF_MAX_STREAMS) reject();
    const before = raw.slice(Math.max(0, match.index - 4096), match.index);
    const header = plainNames(before.slice(before.lastIndexOf('obj') + 1));
    if (!/\/ObjStm(?![A-Za-z0-9])/.test(header)) continue;
    pending--;
    if (!/\/Filter(?![A-Za-z0-9])/.test(header)) continue; // sin comprimir: ya se buscó en el texto completo
    let text = '';
    try {
      // El tope evita que un bloque chico se infle hasta llenar la memoria.
      const block = inflateSync(bytes.subarray(match.index + match[0].length), { maxOutputLength: PDF_MAX_INFLATED - inflated });
      inflated += block.length;
      text = plainNames(block.toString('latin1'));
    } catch {
      reject(); // otra compresión, dañado o demasiado grande: lo que no se puede revisar no pasa
    }
    if (PDF_FORBIDDEN.test(text) || inflated >= PDF_MAX_INFLATED) reject();
  }
  if (pending) reject(); // quedó algún bloque sin abrir
}

/** Devuelve el archivo listo para guardar o lanza ReceiptError con el motivo para mostrarle al cliente. */
export async function cleanReceipt(bytes: Buffer): Promise<CleanReceipt> {
  const kind = receiptKind(bytes);
  if (!kind) throw new ReceiptError(BAD_TYPE, 415);
  if (kind === 'pdf') {
    checkPdf(bytes);
    return { bytes, ext: 'pdf', contentType: 'application/pdf' };
  }
  return { bytes: await redrawImage(bytes), ext: 'jpg', contentType: 'image/jpeg' };
}
