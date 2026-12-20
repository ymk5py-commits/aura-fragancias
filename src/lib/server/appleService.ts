// Servicio web que Apple Wallet llama para registrar dispositivos y bajar pases actualizados.
// Especificación: developer.apple.com/documentation/walletpasses/adding-a-web-service-to-update-passes
// La lógica está separada de la ruta para probarla con una base falsa.
import type { Pool } from 'pg';
import type { GiftCard } from '../giftCards';
import { giftCardFromRow } from '../supabaseMap';
import { buildApplePass } from './applePass';
import { memberFromRow, type LoyaltyMember } from './loyaltyOps';
import { appleConfig, verifyPassToken, type PassKind } from './walletConfig';

export type StoredPass = { data: LoyaltyMember | GiftCard; updatedAt: Date; promo?: { title: string; body: string } };

export type WalletStore = {
  register(device: string, passType: string, serial: string, pushToken: string): Promise<boolean>;
  unregister(device: string, passType: string, serial: string): Promise<void>;
  serialsSince(device: string, passType: string, since?: string): Promise<{ serials: string[]; lastUpdated: string }>;
  loadPass(kind: PassKind, serial: string): Promise<StoredPass | null>;
  pushTokens(passType: string, serial: string): Promise<string[]>;
  dropToken(token: string): Promise<void>;
};

type Reply = { status: number; body?: string | Buffer; headers?: Record<string, string> };

const MAX_DEVICES_PER_PASS = 10;
const SEGMENT = /^[A-Za-z0-9._-]{1,128}$/;
export const kindOfSerial = (serial: string): PassKind => (/^[a-f0-9]{32}$/.test(serial) ? 'loyalty' : 'gift');

function authorized(headers: Headers, serial: string): boolean {
  const token = headers.get('authorization')?.match(/^ApplePass ([a-f0-9]{64})$/)?.[1];
  return Boolean(token) && verifyPassToken(kindOfSerial(serial), serial, token);
}

export async function handle(method: string, parts: string[], headers: Headers, body: string, query: URLSearchParams, store: WalletStore): Promise<Reply> {
  const cfg = appleConfig();
  if (!cfg) return { status: 404 };
  if (!parts.every((p) => SEGMENT.test(p))) return { status: 404 };

  if (parts.length === 1 && parts[0] === 'log' && method === 'POST') {
    let logs: unknown = [];
    try { logs = (JSON.parse(body) as { logs?: unknown }).logs; } catch { /* registro inválido: se ignora */ }
    console.warn('[wallet/apple] log', JSON.stringify(logs).slice(0, 2000));
    return { status: 200 };
  }

  // devices/:device/registrations/:passType[/:serial]
  if (parts[0] === 'devices' && parts[2] === 'registrations' && (parts.length === 4 || parts.length === 5)) {
    const [, device, , passType, serial] = parts;
    if (parts.length === 4) {
      if (method !== 'GET' || passType !== cfg.passTypeId) return { status: 404 };
      const since = query.get('passesUpdatedSince') || undefined;
      const { serials, lastUpdated } = await store.serialsSince(device, passType, since && /^\d{1,20}$/.test(since) ? since : undefined);
      if (!serials.length) return { status: 204 };
      return { status: 200, body: JSON.stringify({ serialNumbers: serials, lastUpdated }), headers: { 'content-type': 'application/json' } };
    }
    if (passType !== cfg.passTypeId || !authorized(headers, serial)) return { status: 401 };
    if (method === 'DELETE') {
      await store.unregister(device, passType, serial);
      return { status: 200 };
    }
    if (method !== 'POST') return { status: 404 };
    let pushToken = '';
    try { pushToken = String((JSON.parse(body) as { pushToken?: unknown }).pushToken ?? ''); } catch { /* cuerpo inválido */ }
    if (!/^[A-Za-z0-9]{1,200}$/.test(pushToken)) return { status: 400 };
    if (!(await store.loadPass(kindOfSerial(serial), serial))) return { status: 401 };
    return { status: (await store.register(device, passType, serial, pushToken)) ? 201 : 200 };
  }

  // passes/:passType/:serial
  if (parts[0] === 'passes' && parts.length === 3 && method === 'GET') {
    const [, passType, serial] = parts;
    if (passType !== cfg.passTypeId || !authorized(headers, serial)) return { status: 401 };
    const kind = kindOfSerial(serial);
    const stored = await store.loadPass(kind, serial);
    if (!stored) return { status: 401 };
    const since = headers.get('if-modified-since');
    if (since && Math.floor(stored.updatedAt.getTime() / 1000) <= Math.floor(new Date(since).getTime() / 1000)) return { status: 304 };
    const pass = await buildApplePass(kind, stored.data, stored.promo);
    return { status: 200, body: pass, headers: { 'content-type': 'application/vnd.apple.pkpass', 'last-modified': stored.updatedAt.toUTCString() } };
  }

  return { status: 404 };
}

/** Promo más reciente (se muestra al dorso de la tarjeta de sellos). */
export async function latestPromo(pool: Pool): Promise<{ title: string; body: string } | undefined> {
  const row = (await pool.query('select title, body from public.wallet_promos order by created_at desc limit 1')).rows[0];
  return row ? { title: String(row.title), body: String(row.body) } : undefined;
}

export function pgWalletStore(pool: Pool): WalletStore {
  return {
    async register(device, passType, serial, pushToken) {
      // Como mucho 10 dispositivos por pase: evita que alguien con el token llene la tabla.
      const r = await pool.query(
        `insert into public.wallet_registrations (device_id, pass_type_id, serial, push_token)
         select $1, $2, $3, $4
         where exists (select 1 from public.wallet_registrations where device_id = $1 and pass_type_id = $2 and serial = $3)
            or (select count(*) from public.wallet_registrations where serial = $3) < $5
         on conflict (device_id, pass_type_id, serial) do update set push_token = excluded.push_token returning (xmax = 0) as inserted`,
        [device, passType, serial, pushToken, MAX_DEVICES_PER_PASS],
      );
      return Boolean(r.rows[0]?.inserted);
    },
    async unregister(device, passType, serial) {
      await pool.query('delete from public.wallet_registrations where device_id = $1 and pass_type_id = $2 and serial = $3', [device, passType, serial]);
    },
    async serialsSince(device, passType, since) {
      const r = await pool.query(
        `select p.serial, (extract(epoch from p.updated_at) * 1000000)::bigint::text as tag
         from public.wallet_registrations r join public.wallet_passes p on p.serial = r.serial
         where r.device_id = $1 and r.pass_type_id = $2 and ($3::bigint is null or (extract(epoch from p.updated_at) * 1000000)::bigint > $3::bigint)`,
        [device, passType, since ?? null],
      );
      const tags = r.rows.map((row) => BigInt(row.tag as string));
      return { serials: r.rows.map((row) => String(row.serial)), lastUpdated: tags.length ? tags.reduce((a, b) => (a > b ? a : b)).toString() : '0' };
    },
    async loadPass(kind, serial) {
      const updated = (await pool.query('select updated_at from public.wallet_passes where kind = $1 and serial = $2', [kind, serial])).rows[0]?.updated_at as Date | undefined;
      if (kind === 'loyalty') {
        const row = (await pool.query('select * from public.loyalty_members where id = $1', [serial])).rows[0];
        if (!row) return null;
        return { data: memberFromRow(row), updatedAt: updated ?? new Date(row.updated_at), promo: await latestPromo(pool) };
      }
      const row = (await pool.query('select * from public.gift_cards where id = $1', [serial])).rows[0];
      if (!row) return null;
      return { data: giftCardFromRow(row), updatedAt: updated ?? new Date(Number(row.activated_at)) };
    },
    async pushTokens(passType, serial) {
      const r = await pool.query('select distinct push_token from public.wallet_registrations where pass_type_id = $1 and serial = $2', [passType, serial]);
      return r.rows.map((row) => String(row.push_token));
    },
    async dropToken(token) {
      await pool.query('delete from public.wallet_registrations where push_token = $1', [token]);
    },
  };
}
