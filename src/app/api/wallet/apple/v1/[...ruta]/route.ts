/* ============================================================
   Servicio web de Apple Wallet: /api/wallet/apple/v1/...
   Apple registra los iPhones que guardaron un pase y baja el pase
   actualizado cuando le avisamos. La lógica está en appleService.ts.
   ============================================================ */

import { getPool } from '../../../../../../lib/server/db';
import { handle, pgWalletStore } from '../../../../../../lib/server/appleService';
import { walletEnabled } from '../../../../../../lib/server/walletConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 64 * 1024;

async function respond(request: Request, params: Promise<{ ruta: string[] }>) {
  if (!walletEnabled().apple) return new Response(null, { status: 404 });
  const { ruta } = await params;
  const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
  if (text.length > MAX_BODY) return new Response(null, { status: 413 });
  try {
    const reply = await handle(request.method, ruta, request.headers, text, new URL(request.url).searchParams, pgWalletStore(getPool()));
    const body = reply.body === undefined ? null : typeof reply.body === 'string' ? reply.body : new Uint8Array(reply.body);
    return new Response(body, { status: reply.status, headers: reply.headers });
  } catch (error) {
    console.error('[wallet/apple]', error instanceof Error ? error.message : 'error');
    return new Response(null, { status: 500 });
  }
}

type Ctx = { params: Promise<{ ruta: string[] }> };
export const GET = (request: Request, { params }: Ctx) => respond(request, params);
export const POST = (request: Request, { params }: Ctx) => respond(request, params);
export const DELETE = (request: Request, { params }: Ctx) => respond(request, params);
