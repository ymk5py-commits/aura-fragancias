import { AdminAuthError, requireAdmin } from '../../../../lib/server/adminAuth';
import { parseArtworkParams } from '../../../../lib/server/artworkRequest';
import { renderProductArtwork, renderProductCutout } from '../../../../lib/server/productArtwork';

export const runtime = 'nodejs';

/**
 * Vista previa para el panel: dibuja la imagen de un perfume que todavía no está en el catálogo
 * (código nuevo y las notas que se van escribiendo). Solo para administradoras: sin sesión no
 * dibuja nada, así que no sirve para gastar CPU desde afuera.
 */
export async function GET(request: Request) {
  try {
    await requireAdmin(request);
  } catch (error) {
    if (error instanceof AdminAuthError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'No se pudo verificar la sesión.' }, { status: 503 });
  }
  const url = new URL(request.url);
  const parsed = parseArtworkParams({
    code: url.searchParams.get('code') || '',
    notes: url.searchParams.get('notes'),
    version: '4',
    view: url.searchParams.get('view'),
  });
  if (!parsed) return new Response('Solicitud inválida', { status: 400, headers: { 'Cache-Control': 'no-store' } });

  try {
    const image = await (parsed.view === 'cutout'
      ? renderProductCutout(parsed.code, parsed.keys, parsed.style)
      : renderProductArtwork(parsed.code, parsed.keys, parsed.style));
    return new Response(new Uint8Array(image), {
      headers: {
        'Content-Type': parsed.view === 'cutout' ? 'image/png' : 'image/jpeg',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('No se pudo componer la vista previa', error);
    return new Response('Imagen temporalmente no disponible', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
