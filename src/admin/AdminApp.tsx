'use client';

import React from 'react';
import { Loader2, Settings } from 'lucide-react';
import { isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import AdminLogin from './AdminLogin';
import AdminDashboard from './AdminDashboard';

const SetupNotice: React.FC = () => (
  <div className="min-h-dvh flex items-center justify-center bg-aura-ink px-5">
    <div className="max-w-lg text-center">
      <Settings size={40} className="text-aura-gold mx-auto mb-5" />
      <h1 className="text-2xl font-luxury text-white mb-3">Falta configurar Supabase</h1>
      <p className="text-white/60 text-sm leading-relaxed mb-6">
        Agregá las variables <code className="text-aura-gold">NEXT_PUBLIC_SUPABASE_URL</code> y
        <code className="text-aura-gold"> NEXT_PUBLIC_SUPABASE_ANON_KEY</code> en un archivo
        <code className="text-aura-gold"> .env</code> (local) y en las variables de la aplicación en Coolify.
        Mirá el archivo <code className="text-aura-gold">.env.example</code> del proyecto.
      </p>
      <a href="/" className="text-[11px] tracking-[0.2em] uppercase text-white/50 hover:text-white transition-colors">← Volver a la tienda</a>
    </div>
  </div>
);

const AdminApp: React.FC<{ version?: string }> = ({ version = '' }) => {
  const { user, loading } = useAuth();

  if (!isSupabaseConfigured) return <SetupNotice />;

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-aura-ink">
        <Loader2 size={28} className="text-aura-gold animate-spin" />
      </div>
    );
  }

  if (!user) return <AdminLogin />;

  return <AdminDashboard version={version} />;
};

export default AdminApp;