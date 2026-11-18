-- ---------------------------------------------------------------------------
-- Cuentas de Caja (18 nov 2026).
-- Desde Configuración → Usuarios las administradoras crean cuentas con
-- app_metadata.aura_role = 'caja' (lo pone el servidor con la clave de servicio;
-- la persona no lo puede cambiar). Esas cuentas solo LEEN ventas, gastos y la
-- configuración de costos (para calcular cada venta). Las escrituras van por
-- /api/admin/<operación>, que a la Caja solo le deja save-sale y save-expense.
-- No ven pedidos, Gift Cards, historial importado, alertas ni reseñas privadas.
-- ---------------------------------------------------------------------------
create or replace function public.is_caja() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'aura_role', '') = 'caja'
$$;
grant execute on function public.is_caja() to anon, authenticated, service_role;

create policy sales_caja_select on public.sales for select to authenticated using (public.is_caja());
create policy expenses_caja_select on public.expenses for select to authenticated using (public.is_caja());
create policy sales_config_caja_select on public.sales_config for select to authenticated using (public.is_caja());
