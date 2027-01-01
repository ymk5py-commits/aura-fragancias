import type { Metadata, Viewport } from 'next';
import AdminApp from '../../admin/AdminApp';
import { panelVersion } from '../../lib/panelVersion';

// Se arma en cada visita para que el navegador no la guarde: como página fija, Safari seguía abriendo la versión anterior.
export const dynamic = 'force-dynamic';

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
  return <AdminApp version={panelVersion(process.env)} />;
}
