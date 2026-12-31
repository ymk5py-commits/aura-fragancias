-- Comprobantes privados, paso 2 de 2 (31 dic 2026). Va DESPUÉS de publicar la tienda nueva y ver que sube un comprobante.
-- Desde acá las direcciones públicas viejas dejan de abrir: los comprobantes se ven solo en el panel, con sesión.
-- Quien tenga abierta la tienda anterior no va a poder adjuntar el archivo, pero su pedido se guarda igual
-- y la página le pide mandar el comprobante por WhatsApp.
-- Para volver atrás: poner public = true y crear de nuevo las políticas de 002_storage.sql.
-- Aplicar como supabase_admin, en una sola transacción.
begin;

-- La lista vale también para el servidor: aunque fallara la revisión, no entra otra cosa.
update storage.buckets
  set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'application/pdf']
  where id = 'comprobantes';

-- Nadie sube desde el navegador; la administradora mira, y no cambia ni borra.
drop policy aura_comprobantes_insert_public on storage.objects;
drop policy aura_comprobantes_admin_all on storage.objects;
create policy aura_comprobantes_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and public.is_admin());

-- Los pedidos nuevos tampoco traen una dirección escrita por el visitante, que el panel mostraba como enlace.
drop policy orders_insert_public on public.orders;
create policy orders_insert_public on public.orders for insert to anon, authenticated
  with check (status = 'pendiente' and id ~ '^[a-f0-9]{32}$' and paid_at is null and pagopar_payment is null
    and receipt_path is null and receipt_url is null);

commit;
