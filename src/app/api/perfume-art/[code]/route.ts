import { getProducts } from '../../../../lib/serverData';
import { parseArtworkParams, resolveCatalogArtwork } from '../../../../lib/server/artworkRequest';
import { renderProductArtwork, renderProductCutout } from '../../../../lib/server/productArtwork';

export const runtime = 'nodejs';

/**
 * Imagen de un perfume del catálogo (frasco, código, notas y agua). Solo se dibuja lo que está en el
 * catálogo y con sus notas reales: una URL inventada no cuesta CPU. La vista previa de un perfume que
 * todavía no existe pasa por /api/admin/perfume-art, que exige sesión de administradora.
 */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const url = new URL(request.url);
  const parsed = parseArtworkParams({ code, notes: url.searchParams.get('notes'), version: url.searchParams.get('v'), view: url.searchParams.get('view') });
  if (!parsed) return new Response('Imagen no disponible', { status: 400 });

  const { products } = await getProducts();
  const resolved = resolveCatalogArtwork(parsed, products);
  if (resolved.kind === 'notfound') return new Response('Imagen no disponible', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  if (resolved.kind === 'redirect') {
    return new Response(null, { status: 308, headers: { Location: resolved.location, 'Cache-Control': 'public, max-age=60' } });
  }

  const { keys, style, view } = resolved.params;
  try {
    const image = await (view === 'cutout' ? renderProductCutout(code, keys, style) : renderProductArtwork(code, keys, style));
    return new Response(new Uint8Array(image), {
      headers: {
        'Content-Type': view === 'cutout' ? 'image/png' : 'image/jpeg',
        'Cache-Control': 'public, max-age=604800, s-maxage=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('No se pudo componer la imagen de perfume', error);
    return new Response('Imagen temporalmente no disponible', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
