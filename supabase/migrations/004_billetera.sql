-- Billetera del celular: tarjeta de sellos Äura y pases de Apple Wallet / Google Wallet.
-- Diseño: docs/superpowers/specs/2026-12-20-billetera-fidelidad-design.md
-- Todas las tablas tienen RLS activado y ninguna política: solo el servidor (conexión directa) las usa.
-- Aplicar ANTES de desplegar el código que las usa (confirmar pedidos escribe en ellas).

create table public.loyalty_members (
  id text primary key check (id ~ '^[a-f0-9]{32}$'),
  name text not null check (char_length(name) between 1 and 80),
  phone text not null unique check (phone ~ '^09[6-9][0-9]{7}$'),
  stamps int not null default 0 check (stamps between 0 and 5),
  rewards_available int not null default 0 check (rewards_available >= 0),
  rewards_redeemed int not null default 0 check (rewards_redeemed >= 0),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Historial. Sin clave foránea a propósito: si se borra un miembro (Ley 6534) los movimientos quedan
-- solo con su id, sin nombre ni celular.
create table public.loyalty_events (
  id text primary key check (char_length(id) between 1 and 200),
  member_id text not null check (member_id ~ '^[a-f0-9]{32}$'),
  kind text not null check (kind in ('alta', 'pedido-web', 'venta', 'premio-canjeado', 'pedido-anulado', 'ajuste')),
  reference text not null default '' check (char_length(reference) <= 200),
  delta int not null check (delta between -1 and 1),
  stamps_after int not null,
  rewards_after int not null,
  created_at timestamptz not null default clock_timestamp()
);
create index loyalty_events_member_idx on public.loyalty_events (member_id, created_at desc);

-- Un origen (pedido web o venta de Caja) da como mucho un sello vigente.
create table public.loyalty_stamp_sources (
  source text primary key check (source ~ '^(pedido|venta):[A-Za-z0-9_-]{1,128}$'),
  member_id text not null references public.loyalty_members (id) on delete cascade,
  active boolean not null,
  updated_at timestamptz not null default now()
);
create index loyalty_stamp_sources_member_idx on public.loyalty_stamp_sources (member_id);

-- Dispositivos de Apple Wallet que guardaron un pase (servicio web de Apple).
create table public.wallet_registrations (
  device_id text not null check (char_length(device_id) between 1 and 128),
  pass_type_id text not null check (char_length(pass_type_id) between 1 and 128),
  serial text not null check (char_length(serial) between 1 and 128),
  push_token text not null check (char_length(push_token) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (device_id, pass_type_id, serial)
);
create index wallet_registrations_serial_idx on public.wallet_registrations (serial);

-- Fecha del último cambio de cada pase: Apple pregunta qué pases cambiaron desde una fecha.
create table public.wallet_passes (
  kind text not null check (kind in ('loyalty', 'gift')),
  serial text not null check (char_length(serial) between 1 and 128),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (kind, serial)
);
create index wallet_passes_updated_idx on public.wallet_passes (updated_at);

-- Avisos pendientes (Apple push / Google). Se insertan en la transacción y se mandan después del commit.
create table public.wallet_outbox (
  id bigserial primary key,
  kind text not null check (kind in ('loyalty', 'gift', 'promo', 'expire')),
  serial text not null check (char_length(serial) between 1 and 128),
  created_at timestamptz not null default now(),
  attempts int not null default 0,
  last_error text check (char_length(last_error) <= 300),
  done_at timestamptz
);
create index wallet_outbox_pending_idx on public.wallet_outbox (created_at) where done_at is null;

create table public.wallet_promos (
  id text primary key check (id ~ '^[a-f0-9]{32}$'),
  title text not null check (char_length(title) between 1 and 40),
  body text not null check (char_length(body) between 1 and 140),
  created_at timestamptz not null default now(),
  created_by text not null default '' check (char_length(created_by) <= 100),
  recipients int not null default 0
);
create index wallet_promos_created_idx on public.wallet_promos (created_at desc);

alter table public.loyalty_members enable row level security;
alter table public.loyalty_events enable row level security;
alter table public.loyalty_stamp_sources enable row level security;
alter table public.wallet_registrations enable row level security;
alter table public.wallet_passes enable row level security;
alter table public.wallet_outbox enable row level security;
alter table public.wallet_promos enable row level security;

revoke all on public.loyalty_members, public.loyalty_events, public.loyalty_stamp_sources, public.wallet_registrations,
  public.wallet_passes, public.wallet_outbox, public.wallet_promos from anon, authenticated;
revoke all on sequence public.wallet_outbox_id_seq from anon, authenticated;

-- Permisos del usuario del servidor (003_usuario_servidor.sql solo cubrió las tablas que ya existían).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'aura_server') then
    grant select, insert, update, delete on public.loyalty_members, public.loyalty_events, public.loyalty_stamp_sources,
      public.wallet_registrations, public.wallet_passes, public.wallet_outbox, public.wallet_promos to aura_server;
    grant usage, select on sequence public.wallet_outbox_id_seq to aura_server;
  end if;
end $$;
