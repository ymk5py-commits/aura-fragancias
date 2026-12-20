// Cola de avisos de la billetera. Las transacciones del panel insertan filas en wallet_outbox;
// después del commit se mandan acá. Si Apple o Google fallan, la fila queda pendiente con su error
// y el panel la puede reintentar: la operación del panel nunca falla por un aviso.
import type { Pool } from 'pg';
import { sendApplePush } from './apns';
import { pgWalletStore, kindOfSerial } from './appleService';
import { googleExpire, googleMessage, googleUpdate } from './googleWallet';
import { appleConfig, walletEnabled, type PassKind } from './walletConfig';

type PushResult = { sent: number; gone: string[]; failed: number };
export type OutboxDeps = {
  enabled?: { apple: boolean; google: boolean };
  passTypeId?: string;
  apple?: (tokens: string[]) => Promise<PushResult>;
  google?: typeof googleUpdate;
  googleMessage?: typeof googleMessage;
  googleExpire?: typeof googleExpire;
};

export const WALLET_OPS = new Set([
  'confirm-order', 'cancel-order', 'redeem-gift-card', 'loyalty-stamp', 'loyalty-redeem', 'loyalty-adjust', 'loyalty-delete', 'wallet-promo', 'wallet-retry',
]);

const MAX_ATTEMPTS = 10;

export async function outboxPending(pool: Pool): Promise<number> {
  return Number((await pool.query('select count(*)::int as n from public.wallet_outbox where done_at is null')).rows[0].n);
}

export async function processOutbox(pool: Pool, deps: OutboxDeps = {}): Promise<{ done: number; failed: number }> {
  const enabled = deps.enabled ?? walletEnabled();
  const passTypeId = deps.passTypeId ?? appleConfig()?.passTypeId ?? '';
  const apple = deps.apple ?? ((tokens: string[]) => sendApplePush(tokens));
  const update = deps.google ?? googleUpdate;
  const message = deps.googleMessage ?? googleMessage;
  const expire = deps.googleExpire ?? googleExpire;
  const store = pgWalletStore(pool);
  const result = { done: 0, failed: 0 };

  async function push(tokens: string[]): Promise<number> {
    if (!enabled.apple || !tokens.length) return 0;
    const r = await apple(tokens);
    for (const token of r.gone) await store.dropToken(token);
    if (r.failed > 0) throw new Error(`Apple no recibió ${r.failed} aviso(s).`);
    return r.sent;
  }

  const client = await pool.connect();
  try {
    await client.query('begin');
    const rows = (await client.query(
      'select id, kind, serial from public.wallet_outbox where done_at is null and attempts < $1 order by id limit 200 for update skip locked',
      [MAX_ATTEMPTS],
    )).rows as { id: string; kind: 'loyalty' | 'gift' | 'promo' | 'expire'; serial: string }[];

    for (const row of rows) {
      try {
        if (row.kind === 'loyalty' || row.kind === 'gift') {
          await push(await store.pushTokens(passTypeId, row.serial));
          if (enabled.google) {
            const stored = await store.loadPass(row.kind as PassKind, row.serial);
            if (stored) await update(row.kind as PassKind, stored.data);
          }
        } else if (row.kind === 'expire') {
          if (enabled.google) await expire(row.serial);
        } else {
          // Una novedad se manda una sola vez: los errores de cada destinatario se anotan pero no se reintenta,
          // para no repetir el aviso a todos (el tope es una por semana).
          const promo = (await client.query('select id, title, body from public.wallet_promos where id = $1', [row.serial])).rows[0];
          const problems: string[] = [];
          if (promo) {
            const content = { id: String(promo.id), title: String(promo.title), body: String(promo.body) };
            const tokens = (await client.query(
              "select distinct push_token from public.wallet_registrations where pass_type_id = $1 and serial ~ '^[a-f0-9]{32}$'",
              [passTypeId],
            )).rows.map((r) => String(r.push_token));
            let reached = 0;
            if (enabled.apple && tokens.length) {
              try {
                const r = await apple(tokens);
                for (const token of r.gone) await store.dropToken(token);
                reached += r.sent;
                if (r.failed) problems.push(`Apple: ${r.failed} sin entregar`);
              } catch (error) { problems.push(`Apple: ${error instanceof Error ? error.message : 'error'}`); }
            }
            if (enabled.google) {
              const members = (await client.query('select id from public.loyalty_members order by created_at')).rows.map((r) => String(r.id));
              let googleErrors = 0;
              for (const id of members) {
                if (kindOfSerial(id) !== 'loyalty') continue;
                try { if ((await message(id, content)) === 'ok') reached++; } catch { googleErrors++; }
              }
              if (googleErrors) problems.push(`Google: ${googleErrors} sin entregar`);
            }
            await client.query('update public.wallet_promos set recipients = $1 where id = $2', [reached, row.serial]);
          }
          await client.query('update public.wallet_outbox set done_at = now(), last_error = $1 where id = $2', [problems.join(' · ').slice(0, 300) || null, row.id]);
          result.done++;
          continue;
        }
        await client.query('update public.wallet_outbox set done_at = now(), last_error = null where id = $1', [row.id]);
        result.done++;
      } catch (error) {
        const text = (error instanceof Error ? error.message : 'Error desconocido').slice(0, 300);
        await client.query('update public.wallet_outbox set attempts = attempts + 1, last_error = $1 where id = $2', [text, row.id]);
        result.failed++;
      }
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return result;
}
