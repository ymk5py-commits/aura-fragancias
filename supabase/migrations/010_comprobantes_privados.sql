-- Comprobantes privados, paso 1 de 2 (31 dic 2026). Va ANTES de publicar la tienda que lo usa.
-- La versión anterior de la tienda sigue funcionando con esta migración aplicada.
-- El archivo ahora entra por el servidor (/api/receipt), que lo revisa y anota acá la ruta dentro de la carpeta.
-- Aplicar como supabase_admin (dueño de las tablas), en una sola transacción.
begin;

alter table public.orders add column receipt_path text
  check (receipt_path ~ '^[a-f0-9]{32}/[a-f0-9-]{36}\.(jpg|pdf)$' and split_part(receipt_path, '/', 1) = id);

-- Igual que antes, y además el visitante no puede escribir la ruta: eso lo hace solo el servidor.
drop policy orders_insert_public on public.orders;
create policy orders_insert_public on public.orders for insert to anon, authenticated
  with check (status = 'pendiente' and id ~ '^[a-f0-9]{32}$' and paid_at is null and pagopar_payment is null and receipt_path is null);

commit;
