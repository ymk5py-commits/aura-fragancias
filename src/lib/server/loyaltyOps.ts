// Transacciones de la tarjeta de sellos y de la billetera. Mismo estilo que adminOps.ts: cada
// función recibe el cliente de una transacción abierta, bloquea lo que toca y valida en el servidor.
import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Order } from '../../types';
import { PROMO_INTERVAL_MS, addStamp, orderEarnsStamp, redeemReward, removeStamp, validatePromo, type LoyaltyState } from '../loyalty';
import { normalizePhone, validateName } from '../validation';
import { walletEnabled, walletLink, type PassKind } from './walletConfig';

export type LoyaltyMember = {
  id: string;
  name: string;
  phone: string;
  stamps: number;
  rewardsAvailable: number;
  rewardsRedeemed: number;
  consentAt: string;
  createdAt: string;
  updatedAt: string;
};

type Row = Record<string, unknown>;
type EventKind = 'alta' | 'pedido-web' | 'venta' | 'premio-canjeado' | 'pedido-anulado' | 'ajuste';

const MEMBER_ID = /^[a-f0-9]{32}$/;
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const OPERATION_ID = /^[A-Za-z0-9_-]{8,100}$/;

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value ?? ''));

export function memberFromRow(row: Row): LoyaltyMember {
  return {
    id: String(row.id), name: String(row.name), phone: String(row.phone),
    stamps: Number(row.stamps), rewardsAvailable: Number(row.rewards_available), rewardsRedeemed: Number(row.rewards_redeemed),
    consentAt: iso(row.consent_at), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  };
}

const stateOf = (m: LoyaltyMember): LoyaltyState => ({ stamps: m.stamps, rewardsAvailable: m.rewardsAvailable, rewardsRedeemed: m.rewardsRedeemed });

async function lock(client: PoolClient, name: string) {
  await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [name]);
}

async function lockedMember(client: PoolClient, memberId: string): Promise<LoyaltyMember> {
  if (!MEMBER_ID.test(String(memberId))) throw new Error('No encontramos ese miembro.');
  await lock(client, `loyalty:${memberId}`);
  const row = (await client.query('select * from public.loyalty_members where id = $1 for update', [memberId])).rows[0];
  if (!row) throw new Error('No encontramos ese miembro.');
  return memberFromRow(row);
}

/** Marca el pase como cambiado (Apple lo vuelve a pedir) y encola su aviso. */
export async function touchPass(client: PoolClient, kind: 'loyalty' | 'gift', serial: string) {
  await client.query(
    `insert into public.wallet_passes (kind, serial, updated_at) values ($1, $2, clock_timestamp())
     on conflict (kind, serial) do update set updated_at = clock_timestamp()`,
    [kind, serial],
  );
  await enqueue(client, kind, serial);
}

async function enqueue(client: PoolClient, kind: 'loyalty' | 'gift' | 'promo' | 'expire', serial: string) {
  await client.query(
    `insert into public.wallet_outbox (kind, serial) select $1, $2
     where not exists (select 1 from public.wallet_outbox where kind = $1 and serial = $2 and done_at is null and attempts = 0)`,
    [kind, serial],
  );
}

async function saveState(client: PoolClient, member: LoyaltyMember, next: LoyaltyState, event: { id: string; kind: EventKind; reference: string; delta: number }) {
  await client.query(
    'insert into public.loyalty_events (id, member_id, kind, reference, delta, stamps_after, rewards_after) values ($1, $2, $3, $4, $5, $6, $7)',
    [event.id, member.id, event.kind, event.reference.slice(0, 200), event.delta, next.stamps, next.rewardsAvailable],
  );
  await client.query(
    'update public.loyalty_members set stamps = $1, rewards_available = $2, rewards_redeemed = $3, updated_at = now() where id = $4',
    [next.stamps, next.rewardsAvailable, next.rewardsRedeemed, member.id],
  );
  await touchPass(client, 'loyalty', member.id);
}

/**
 * Activa o desactiva el sello de un origen (pedido web o venta de Caja). Un origen da como mucho un
 * sello vigente: repetir el mismo estado no cambia nada. Devuelve true si algo cambió.
 */
export async function setSourceStamp(client: PoolClient, input: { memberId: string; source: string; active: boolean; kind: EventKind; reference: string }): Promise<boolean> {
  const member = await lockedMember(client, input.memberId);
  const current = (await client.query('select * from public.loyalty_stamp_sources where source = $1 for update', [input.source])).rows[0];
  if (current ? current.active === input.active : !input.active) return false;
  let next: LoyaltyState;
  let delta: number;
  if (input.active) {
    next = addStamp(stateOf(member));
    delta = 1;
  } else {
    const removed = removeStamp(stateOf(member));
    next = removed.state;
    delta = removed.changed ? -1 : 0;
  }
  const n = Number((await client.query("select count(*)::int as n from public.loyalty_events where id like $1 || ':%'", [input.source])).rows[0].n);
  await client.query(
    `insert into public.loyalty_stamp_sources (source, member_id, active, updated_at) values ($1, $2, $3, now())
     on conflict (source) do update set active = excluded.active, updated_at = now()`,
    [input.source, member.id, input.active],
  );
  await saveState(client, member, next, { id: `${input.source}:${n}`, kind: input.kind, reference: input.reference, delta });
  return true;
}

/** Sello automático de un pedido web: lo activa al confirmar y lo desactiva al anular. */
export async function stampForOrder(client: PoolClient, order: Order, active: boolean): Promise<void> {
  const source = `pedido:${order.id}`;
  if (!SAFE_ID.test(String(order.id))) return;
  const existing = (await client.query('select member_id from public.loyalty_stamp_sources where source = $1', [source])).rows[0];
  let memberId = existing?.member_id as string | undefined;
  if (!memberId) {
    if (!active || !orderEarnsStamp(order)) return;
    const phone = normalizePhone(order.phone || '');
    if (!phone) return;
    memberId = (await client.query('select id from public.loyalty_members where phone = $1', [phone])).rows[0]?.id;
    if (!memberId) return;
  }
  await setSourceStamp(client, {
    memberId, source, active, kind: active ? 'pedido-web' : 'pedido-anulado', reference: order.orderId || order.id,
  });
}

export async function createMember(client: PoolClient, input: { name: string; phone: string }): Promise<{ id: string } | { exists: true }> {
  const name = String(input.name ?? '').trim();
  const nameError = validateName(name);
  if (nameError) throw new Error(nameError);
  if (name.length > 80) throw new Error('El nombre puede tener hasta 80 caracteres.');
  const phone = normalizePhone(String(input.phone ?? ''));
  if (!phone) throw new Error('Escribí un celular paraguayo válido, ej.: 0981 123 456.');
  await lock(client, `loyalty-phone:${phone}`);
  if ((await client.query('select 1 from public.loyalty_members where phone = $1', [phone])).rowCount) return { exists: true };
  const id = randomBytes(16).toString('hex');
  await client.query('insert into public.loyalty_members (id, name, phone, consent_at) values ($1, $2, $3, now())', [id, name, phone]);
  await client.query('insert into public.loyalty_events (id, member_id, kind, delta, stamps_after, rewards_after) values ($1, $2, $3, 0, 0, 0)', [`alta:${id}`, id, 'alta']);
  await client.query('insert into public.wallet_passes (kind, serial) values ($1, $2) on conflict do nothing', ['loyalty', id]);
  return { id };
}

/** Sello por una venta de Caja (local o WhatsApp). Un sello por venta; las ventas web suman solas. */
export async function loyaltyStamp(client: PoolClient, input: { memberId: string; saleId: string; operationId?: string }) {
  const saleId = String(input.saleId ?? '').trim();
  if (!SAFE_ID.test(saleId)) throw new Error('Esa venta no existe o está anulada.');
  const sale = (await client.query('select id, status, source_order_id, phone from public.sales where id = $1', [saleId])).rows[0];
  if (!sale || sale.status === 'anulada') throw new Error('Esa venta no existe o está anulada.');
  if (sale.source_order_id) throw new Error('Las ventas web suman el sello solas al confirmar el pedido.');
  const changed = await setSourceStamp(client, { memberId: input.memberId, source: `venta:${saleId}`, active: true, kind: 'venta', reference: saleId });
  // Aviso para el panel (no bloquea): null si la venta no tiene celular cargado.
  const salePhone = normalizePhone(String(sale.phone ?? ''));
  const memberPhone = (await client.query('select phone from public.loyalty_members where id = $1', [input.memberId])).rows[0]?.phone;
  return { changed, phoneMatches: salePhone ? salePhone === memberPhone : null };
}

export async function loyaltyRedeem(client: PoolClient, input: { memberId: string; operationId: string }) {
  if (!OPERATION_ID.test(String(input.operationId ?? ''))) throw new Error('Operación inválida.');
  const member = await lockedMember(client, input.memberId);
  const eventId = `canje:${input.operationId}`;
  if ((await client.query('select 1 from public.loyalty_events where id = $1', [eventId])).rowCount) return;
  await saveState(client, member, redeemReward(stateOf(member)), { id: eventId, kind: 'premio-canjeado', reference: '', delta: 0 });
}

export async function loyaltyAdjust(client: PoolClient, input: { memberId: string; delta: 1 | -1; reason: string; operationId: string }) {
  if (!OPERATION_ID.test(String(input.operationId ?? ''))) throw new Error('Operación inválida.');
  if (input.delta !== 1 && input.delta !== -1) throw new Error('El ajuste es de un sello, para sumar o para restar.');
  const reason = String(input.reason ?? '').trim();
  if (!reason || reason.length > 200) throw new Error('Escribí el motivo del ajuste (hasta 200 caracteres).');
  const member = await lockedMember(client, input.memberId);
  const eventId = `ajuste:${input.operationId}`;
  if ((await client.query('select 1 from public.loyalty_events where id = $1', [eventId])).rowCount) return;
  let next: LoyaltyState;
  if (input.delta === 1) next = addStamp(stateOf(member));
  else {
    const removed = removeStamp(stateOf(member));
    if (!removed.changed) throw new Error('No hay sellos para descontar.');
    next = removed.state;
  }
  await saveState(client, member, next, { id: eventId, kind: 'ajuste', reference: reason, delta: input.delta });
}

/** Borra los datos personales de un miembro a su pedido (Ley 6534). Exige escribir su celular. */
export async function loyaltyDelete(client: PoolClient, input: { memberId: string; confirmPhone: string }) {
  const member = await lockedMember(client, input.memberId);
  if (normalizePhone(String(input.confirmPhone ?? '')) !== member.phone) throw new Error('El celular no coincide. No se borró nada.');
  await client.query('delete from public.loyalty_members where id = $1', [member.id]);
  await client.query('delete from public.wallet_registrations where serial = $1', [member.id]);
  await client.query("delete from public.wallet_passes where kind = 'loyalty' and serial = $1", [member.id]);
  await enqueue(client, 'expire', member.id);
}

export async function walletPromo(client: PoolClient, input: { title: string; body: string; adminId: string }) {
  const error = validatePromo(input.title, input.body);
  if (error) throw new Error(error);
  await lock(client, 'wallet:promo');
  const last = (await client.query('select max(created_at) as at from public.wallet_promos')).rows[0]?.at as Date | null;
  if (last && Date.now() - new Date(last).getTime() < PROMO_INTERVAL_MS) {
    const nextAt = new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(last).getTime() + PROMO_INTERVAL_MS);
    throw new Error(`Ya mandaste una novedad esta semana. La próxima se habilita el ${nextAt}.`);
  }
  const promoId = randomBytes(16).toString('hex');
  await client.query('insert into public.wallet_promos (id, title, body, created_by) values ($1, $2, $3, $4)', [promoId, input.title.trim(), input.body.trim(), String(input.adminId ?? '').slice(0, 100)]);
  await client.query("update public.wallet_passes set updated_at = clock_timestamp() where kind = 'loyalty'");
  await enqueue(client, 'promo', promoId);
  return { promoId };
}

// ---------------------------------------------------------------- lecturas del panel
// Las tablas de la billetera no tienen políticas RLS: el panel las lee por estas operaciones.

export type LoyaltyEventView = { id: string; kind: string; reference: string; delta: number; stampsAfter: number; rewardsAfter: number; createdAt: string };

export async function walletMembers(client: PoolClient, input: { query?: string }): Promise<LoyaltyMember[]> {
  const query = String(input?.query ?? '').trim().slice(0, 60);
  const digits = query.replace(/\D/g, '').replace(/^595/, '0');
  const rows = digits.length >= 3 && digits.length === query.replace(/[\s+()-]/g, '').length
    ? (await client.query('select * from public.loyalty_members where phone like $1 order by updated_at desc limit 50', [`%${digits}%`])).rows
    : (await client.query("select * from public.loyalty_members where $1 = '' or name ilike $2 order by updated_at desc limit 50", [query, `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`])).rows;
  return rows.map(memberFromRow);
}

export async function walletMember(client: PoolClient, input: { id: string }) {
  const id = String(input?.id ?? '');
  const row = MEMBER_ID.test(id) ? (await client.query('select * from public.loyalty_members where id = $1', [id])).rows[0] : undefined;
  if (!row) throw new Error('No encontramos ese miembro.');
  const events = (await client.query('select * from public.loyalty_events where member_id = $1 order by created_at desc, id desc limit 50', [id])).rows;
  return {
    member: memberFromRow(row),
    events: events.map((e): LoyaltyEventView => ({
      id: String(e.id), kind: String(e.kind), reference: String(e.reference), delta: Number(e.delta),
      stampsAfter: Number(e.stamps_after), rewardsAfter: Number(e.rewards_after), createdAt: iso(e.created_at),
    })),
  };
}

export async function walletLinks(client: PoolClient, input: { kind: PassKind; serial: string }) {
  if (!walletEnabled().any) throw new Error('La billetera está apagada: falta configurar WALLET_SECRET (ver docs/BILLETERA.md).');
  const kind = input?.kind === 'gift' ? 'gift' : input?.kind === 'loyalty' ? 'loyalty' : null;
  const serial = String(input?.serial ?? '');
  if (!kind || !SAFE_ID.test(serial)) throw new Error('No encontramos ese pase.');
  const table = kind === 'gift' ? 'gift_cards' : 'loyalty_members';
  if (!(await client.query(`select 1 from public.${table} where id = $1`, [serial])).rowCount) throw new Error('No encontramos ese pase.');
  return { url: walletLink(kind, serial) };
}

export async function walletSummary(client: PoolClient) {
  const one = async (sql: string) => (await client.query(sql)).rows[0];
  const counts = await one(`select
      (select count(*)::int from public.loyalty_members) as members,
      (select coalesce(sum(rewards_available), 0)::int from public.loyalty_members) as rewards_pending,
      (select count(distinct device_id)::int from public.wallet_registrations) as apple_devices,
      (select count(*)::int from public.wallet_outbox where done_at is null) as outbox_pending`);
  const errors = (await client.query("select kind, last_error, attempts from public.wallet_outbox where done_at is null and last_error is not null order by id desc limit 5")).rows;
  const promo = await one('select title, body, created_at, recipients from public.wallet_promos order by created_at desc limit 1');
  return {
    enabled: walletEnabled(),
    members: Number(counts.members),
    rewardsPending: Number(counts.rewards_pending),
    appleDevices: Number(counts.apple_devices),
    outboxPending: Number(counts.outbox_pending),
    outboxErrors: errors.map((e) => ({ kind: String(e.kind), error: String(e.last_error), attempts: Number(e.attempts) })),
    lastPromo: promo ? { title: String(promo.title), body: String(promo.body), createdAt: iso(promo.created_at), recipients: Number(promo.recipients) } : null,
    nextPromoAt: promo ? new Date(promo.created_at).getTime() + PROMO_INTERVAL_MS : 0,
  };
}
