-- La bolsa va aparte del frasco (31 dic 2026): es una sola para todos los tamaños y cada venta dice cuántas lleva.
-- Antes su costo se sumaba por frasco, dentro del costo de cada presentación.
-- Va antes de publicar el panel que la usa; la versión anterior sigue funcionando con esta tabla.
-- Las ventas ya cargadas quedan sin dato: su bolsa está en el costo de cada frasco, que no cambia.
-- Aplicar como supabase_admin (dueño de las tablas), en una sola transacción.
begin;

alter table public.sales
  add column bags integer check (bags between 0 and 1000),
  add column bag_cost bigint check (bag_cost between 0 and 1000000000000),
  add constraint sales_bags_with_cost_check check ((bags is null) = (bag_cost is null));

-- Costos: saca la bolsa de cada presentación y la deja una sola vez, a Gs. 1.300
-- (200 bolsas por Gs. 240.000 más Gs. 20.000 de delivery). Aplicarla dos veces no resta dos veces.
update public.sales_config set
  costs = (
    select jsonb_object_agg(c.key, to_jsonb((c.value #>> '{}')::numeric - coalesce((recipe #>> array['packaging', c.key, 'bag'])::numeric, 0)))
    from jsonb_each(costs) c
  ),
  recipe = recipe || jsonb_build_object(
    'bagCost', 1300,
    'packaging', (select jsonb_object_agg(p.key, p.value || '{"bag": 0}') from jsonb_each(recipe -> 'packaging') p)
  ),
  updated_at = now()
where id = 'costs' and recipe ? 'packaging' and not recipe ? 'bagCost';

commit;
