// Comprobantes de transferencia: lo que comparten el checkout, el panel y el servidor.
// El archivo entra por POST /api/receipt, que lo revisa antes de guardarlo en una carpeta privada.

export const RECEIPTS_BUCKET = 'comprobantes';
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024; // 5 MB
/** Tipos uno por uno: `image/*` deja pasar SVG, que puede llevar código. Con esta lista el iPhone convierte sus fotos HEIC a JPG. */
export const RECEIPT_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const RECEIPT_ACCEPT = RECEIPT_TYPES.join(',');
/** Cabecera con el id de fila del pedido recién guardado: 128 bits al azar que solo conoce ese navegador. */
export const RECEIPT_ORDER_HEADER = 'x-aura-order';

/** Primer filtro, en el navegador. Devuelve null si está OK. Quien decide es el servidor, mirando el contenido. */
export function validateReceipt(file: { type: string; size: number }): string | null {
  // Algunos celulares no informan el tipo: en ese caso lo resuelve el servidor.
  if (file.type && !RECEIPT_TYPES.includes(file.type)) return 'Ese formato no se puede subir. Probá con una captura de pantalla, una foto JPG o PNG, o un PDF.';
  if (file.size === 0) return 'El archivo está vacío.';
  if (file.size > MAX_RECEIPT_BYTES) return 'El archivo supera los 5 MB. Probá con una captura de pantalla.';
  return null;
}

/** Prefijo de las direcciones públicas que se guardaban hasta diciembre de 2026, cuando la carpeta era abierta. */
const LEGACY_PREFIX = `/storage/v1/object/public/${RECEIPTS_BUCKET}/`;

/**
 * Ruta del comprobante dentro de la carpeta privada, o null si el pedido no tiene.
 * En los pedidos viejos sale de la dirección pública, y solo si es de nuestro propio almacén: ese campo lo
 * escribía el navegador del visitante, así que cualquier otra dirección se ignora y nunca se muestra como enlace.
 */
export function receiptPathOf(order: { receiptPath?: string; receiptUrl?: string }, supabaseUrl: string | undefined): string | null {
  if (order.receiptPath) return order.receiptPath;
  if (!order.receiptUrl || !supabaseUrl) return null;
  try {
    const url = new URL(order.receiptUrl);
    if (url.origin !== new URL(supabaseUrl).origin || !url.pathname.startsWith(LEGACY_PREFIX)) return null;
    const name = decodeURIComponent(url.pathname.slice(LEGACY_PREFIX.length));
    return /^[A-Za-z0-9._-]{20,200}$/.test(name) ? name : null;
  } catch {
    return null;
  }
}

export const isPdfReceipt = (path: string) => path.toLowerCase().endsWith('.pdf');
