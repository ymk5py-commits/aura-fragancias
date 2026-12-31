-- Borrar ventas y gastos, y corregir o borrar movimientos de stock (31 dic 2026).
-- Lo borra o corrige el servidor (/api/admin/*, solo administradoras). Antes guarda una copia de cómo estaba,
-- con quién y cuándo: el panel no la muestra, pero permite recuperar algo borrado por error.
-- Va antes de publicar el panel que lo usa; la versión anterior sigue funcionando con esta tabla.
-- Aplicar como supabase_admin (dueño de las tablas), en una sola transacción.
begin;

create table public.erp_history (
  id bigint generated always as identity primary key,
  entity text not null check (entity in ('venta', 'gasto', 'stock')),
  action text not null check (action in ('borrar', 'editar')),
  record_id text not null check (char_length(record_id) <= 128),
  before jsonb not null,
  -- Cuenta del panel que lo hizo (auth.users.id).
  changed_by text not null check (char_length(changed_by) between 1 and 128),
  changed_at timestamptz not null default now()
);
create index erp_history_record_idx on public.erp_history (record_id);

-- Sin políticas ni permisos para el navegador: guarda nombres y teléfonos de clientes. El servidor agrega y lee, no cambia.
alter table public.erp_history enable row level security;
revoke all on public.erp_history from anon, authenticated, aura_server;
grant select, insert on public.erp_history to aura_server;

grant update (kind, ml, notes), delete on public.stock_moves to aura_server;

commit;
