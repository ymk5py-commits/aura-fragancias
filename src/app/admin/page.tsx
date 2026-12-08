import type { Metadata, Viewport } from 'next';
import AdminApp from '../../admin/AdminApp';

// El panel se instala como una app aparte («Äura Panel»), con su propio ícono y que abre directo en /admin.
export const metadata: Metadata = {
  title: 'Panel Admin | Äura',
  robots: { index: false, follow: false },
  manifest: '/admin.webmanifest',
  applicationName: 'Äura Panel',
  appleWebApp: { capable: true, title: 'Äura Panel', statusBarStyle: 'black' },
  icons: { apple: '/icons/panel-apple-touch.png' },
};

export const viewport: Viewport = { themeColor: '#211719' };

export default function AdminPage() {
  return <AdminApp />;
}
