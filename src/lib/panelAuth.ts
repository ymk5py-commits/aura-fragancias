// Piezas puras del inicio de sesión del panel (sin React ni Supabase), para poder probarlas.

/** 'admin' = administradora (todo el panel); 'caja' = cuenta creada desde Configuración → Usuarios (solo Caja / ERP). */
export type PanelRole = 'admin' | 'caja';

/** Rol del panel según app_metadata (lo asigna el servidor). Sin rol, la cuenta no entra. */
export const panelRole = (user: { app_metadata?: unknown } | null | undefined): PanelRole | null => {
  const role = (user?.app_metadata as { aura_role?: string } | undefined)?.aura_role;
  return role === 'admin' || role === 'caja' ? role : null;
};
