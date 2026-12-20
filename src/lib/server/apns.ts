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
      let status = 0;
      let reply = '';
      request.on('response', (headers) => { status = Number(headers[':status']); });
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => { if (reply.length < 1000) reply += chunk; });
      request.on('error', () => undefined);
      request.on('close', () => {
        let reason = '';
        try { reason = String((JSON.parse(reply) as { reason?: unknown }).reason ?? ''); } catch { /* sin cuerpo */ }
        if (status === 200) result.sent++;
        else if (status === 410 || (status === 400 && reason === 'BadDeviceToken')) result.gone.push(token);
        else result.failed++;
        resolve();
      });
      request.end('{}');
    })));
  } finally {
    session.close();
  }
  return result;
}
