// Descarga de un pase desde la página firmada: Apple recibe el .pkpass y Google una redirección al
// enlace «Agregar a Google Wallet». Firma inválida y serial inexistente responden lo mismo.
import { buildApplePass } from './applePass';
import type { WalletStore } from './appleService';
import { googleSaveUrl } from './googleWallet';
import { kindFromRouteType, verifyPassToken, walletEnabled } from './walletConfig';

type Reply = { status: number; body?: string | Buffer; headers?: Record<string, string> };
const NOT_FOUND: Reply = { status: 404, body: 'No encontrado', headers: { 'content-type': 'text/plain; charset=utf-8' } };

export async function passDownload(tipo: string, serial: string, firma: string, wantsGoogle: boolean, store: Pick<WalletStore, 'loadPass'>): Promise<Reply> {
  const kind = kindFromRouteType(tipo);
  const enabled = walletEnabled();
  if (!kind || !/^[A-Za-z0-9_-]{1,128}$/.test(serial) || !verifyPassToken(kind, serial, firma)) return NOT_FOUND;
  if (wantsGoogle ? !enabled.google : !enabled.apple) return NOT_FOUND;
  const stored = await store.loadPass(kind, serial);
  if (!stored) return NOT_FOUND;
  if (wantsGoogle) return { status: 302, headers: { location: await googleSaveUrl(kind, stored.data), 'cache-control': 'no-store' } };
  const pass = await buildApplePass(kind, stored.data, stored.promo);
  return {
    status: 200,
    body: pass,
    headers: {
      'content-type': 'application/vnd.apple.pkpass',
      'content-disposition': `attachment; filename="${kind === 'gift' ? 'gift-card-aura' : 'tarjeta-aura'}.pkpass"`,
      'cache-control': 'no-store',
    },
  };
}
