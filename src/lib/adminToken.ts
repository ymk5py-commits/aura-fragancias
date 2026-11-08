import { getSupabase } from './supabase';

/** Encabezado Authorization con la sesión del panel, para las rutas /api que exigen administradora. */
export async function adminAuthHeaders(): Promise<Record<string, string>> {
  const sb = await getSupabase();
  const token = (await sb.auth.getSession()).data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
