-- Stock de perfume preparado, en mililitros por código (30 dic 2026).
-- Cada fila es un conteo (lo que hay), una entrada o una salida. No se guarda el saldo: el panel lo calcula
-- con estas filas y las ventas de Caja (src/lib/stock.ts), así editar o anular una venta corrige el stock.
-- Las filas no se modifican ni se borran: un error se corrige con otro conteo.
-- Las administradoras y las cuentas de Caja leen; escribe solo el servidor (/api/admin/stock-moves, administradoras).
-- Aplicar como supabase_admin (dueño de las tablas), en una sola transacción.
begin;

create table public.stock_moves (
  id text primary key check (char_length(id) <= 128),
  code text not null check (char_length(code) between 1 and 60),
  kind text not null check (kind in ('conteo', 'entrada', 'salida')),
  ml integer not null check (ml between 0 and 1000000),
  notes text not null default '' check (char_length(notes) <= 300),
  created_at timestamptz not null default now(),
  check (kind = 'conteo' or ml > 0)
);
create index stock_moves_code_idx on public.stock_moves (code, created_at desc);

alter table public.stock_moves enable row level security;
create policy stock_moves_admin_select on public.stock_moves for select to authenticated using (public.is_admin());
create policy stock_moves_caja_select on public.stock_moves for select to authenticated using (public.is_caja());

revoke all on public.stock_moves from anon, authenticated;
grant select on public.stock_moves to authenticated;
revoke all on public.stock_moves from aura_server;
grant select, insert on public.stock_moves to aura_server;

alter publication supabase_realtime add table public.stock_moves;

commit;
