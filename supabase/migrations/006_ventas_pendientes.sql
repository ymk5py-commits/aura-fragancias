-- Ventas que se pagan otro día (10 dic 2026).
-- Una venta puede quedar 'pendiente' y pagarse después. Al marcarla pagada se guarda la fecha del
-- pago (paid_at) y cuánto entró ese día (paid_amount): el flujo de caja cuenta ese monto en el mes
-- del pago y el resto de lo cobrado (la seña) en el mes de la venta. Las ventas sin fecha de pago
-- se calculan igual que antes.
-- Aplicar como supabase_admin (dueño de la tabla), en una sola transacción.
alter table public.sales
  add column paid_at date,
  add column paid_amount bigint not null default 0;

alter table public.sales add constraint sales_paid_check check (
  (paid_at is null) = (paid_amount = 0)
  and paid_amount between 0 and collected
  and (paid_at is null or (status <> 'pendiente' and paid_at >= date))
);

create index sales_paid_at_idx on public.sales (paid_at) where paid_at is not null;
create index sales_pending_idx on public.sales (date) where status = 'pendiente';
