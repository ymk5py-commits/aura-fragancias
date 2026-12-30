-- Los mililitros de stock aceptan hasta dos decimales, como los muestra la balanza: 310,7 (30 dic 2026).
-- Va antes de publicar el panel que los envía; la versión anterior sigue funcionando con esta columna.
-- Aplicar como supabase_admin (dueño de las tablas), en una sola transacción.
begin;

alter table public.stock_moves alter column ml type numeric(9, 2);

commit;
