/* GET /api/wallet/pase/<tarjeta|regalo>/<serial>/<firma>[?google=1] — baja el pase de Apple o lleva a Google Wallet. */
import { pgWalletStore } from '../../../../../../../lib/server/appleService';
import { getPool } from '../../../../../../../lib/server/db';
import { passDownload } from '../../../../../../../lib/server/walletPassRoute';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ tipo: string; serial: string; firma: string }> }) {
  const { tipo, serial, firma } = await params;
  try {
    const reply = await passDownload(tipo, serial, firma, new URL(request.url).searchParams.get('google') === '1', pgWalletStore(getPool()));
    const body = reply.body === undefined ? null : typeof reply.body === 'string' ? reply.body : new Uint8Array(reply.body);
    return new Response(body, { status: reply.status, headers: reply.headers });
  } catch (error) {
    console.error('[wallet/pase]', error instanceof Error ? error.message : 'error');
    return new Response('No pudimos preparar el pase. Probá de nuevo en un rato.', { status: 500 });
  }
}
