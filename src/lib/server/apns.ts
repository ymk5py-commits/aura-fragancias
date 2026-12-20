// Avisos a Apple Wallet por APNs: un POST vacío por dispositivo hace que el iPhone pida el pase
// actualizado y muestre el changeMessage del campo que cambió.
import { connect, constants } from 'node:http2';
import { appleConfig } from './walletConfig';

const APNS = 'https://api.push.apple.com';

export async function sendApplePush(
  tokens: string[],
  cfg = appleConfig(),
  origin = APNS,
): Promise<{ sent: number; gone: string[]; failed: number }> {
  const result = { sent: 0, gone: [] as string[], failed: 0 };
  if (!cfg || tokens.length === 0) return result;
  const session = connect(origin, { cert: cfg.cert, key: cfg.key, passphrase: cfg.passphrase });
  session.on('error', () => undefined);
  try {
    await Promise.all(tokens.map((token) => new Promise<void>((resolve) => {
      const request = session.request({ ':method': 'POST', ':path': `/3/device/${token}`, 'apns-topic': cfg.passTypeId, 'content-type': 'application/json' });
      request.setTimeout(10_000, () => request.close(constants.NGHTTP2_CANCEL));
      let counted = false;
      request.on('response', (headers) => {
        counted = true;
        const status = Number(headers[':status']);
        if (status === 200) result.sent++;
        else if (status === 410) result.gone.push(token);
        else result.failed++;
      });
      request.on('error', () => undefined);
      request.on('close', () => { if (!counted) result.failed++; resolve(); });
      request.resume();
      request.end('{}');
    })));
  } finally {
    session.close();
  }
  return result;
}
