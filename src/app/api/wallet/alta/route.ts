/* POST /api/wallet/alta — alta en la tarjeta de sellos (ver src/lib/server/walletSignup.ts). */
import { transaction } from '../../../../lib/server/db';
import { createMember } from '../../../../lib/server/loyaltyOps';
import { signup } from '../../../../lib/server/walletSignup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '';
  try {
    const reply = await signup(await request.text(), ip, (input) => transaction((client) => createMember(client, input)));
    return Response.json(reply.body, { status: reply.status });
  } catch (error) {
    console.error('[wallet/alta]', error instanceof Error ? error.message : 'error');
    return Response.json({ error: 'No pudimos crear tu tarjeta. Probá de nuevo en un rato.' }, { status: 500 });
  }
}
