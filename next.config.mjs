import { buildCsp, CSP_REPORT_ONLY } from './csp.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  turbopack: {
    root: import.meta.dirname,
  },
  outputFileTracingIncludes: {
    '/api/perfume-art/*': ['./public/products/botanico-v3/_assets/**', './public/products/botanico-v4/_assets/**', './public/brand/aura-wordmark-black.svg'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    localPatterns: [
      { pathname: '**', search: '' },
      { pathname: '/api/perfume-art/*' },
    ],
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      // Fotos subidas desde el panel: almacenamiento del Supabase propio.
      { protocol: 'https', hostname: 'db.aurafragancias.store', pathname: '/storage/v1/object/public/**' },
      // Fotos antiguas (Firebase Storage): sirve las descargas desde
      // firebasestorage.googleapis.com con el bucket en la ruta, no como host.
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        pathname: '/v0/b/aura-fragancias.firebasestorage.app/o/**',
      },
    ],
  },
};
// Headers de seguridad en todas las rutas. Antes vivían en vercel.json; aquí valen igual
// en Vercel y en el servidor propio (Coolify).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  // En MODO DE PRUEBA: el navegador avisa qué bloquearía pero no bloquea nada. Pasar a
  // 'Content-Security-Policy' recién después de revisar los avisos (ver csp.mjs).
  {
    key: CSP_REPORT_ONLY,
    value: buildCsp({
      dev: process.env.NODE_ENV !== 'production',
      // Supabase propio: lecturas, inicio de sesión y subida de fotos del panel (https) y tiempo real (wss).
      // Se lee al compilar: si falta NEXT_PUBLIC_SUPABASE_URL al construir, el panel generaría avisos de más.
      connect: supabaseUrl?.startsWith('https://') ? [supabaseUrl, supabaseUrl.replace('https://', 'wss://')] : [],
    }),
  },
];
// Los banners y fotos locales cambian poco: una semana de caché en el navegador.
nextConfig.headers = async () => [
  { source: '/(.*)', headers: securityHeaders },
  {
    source: '/banners/:path*',
    headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
  },
  // El service worker se revisa en cada visita: una versión nueva llega apenas se despliega.
  {
    source: '/sw.js',
    headers: [
      { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
      { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
    ],
  },
  {
    source: '/:file(manifest|admin).webmanifest',
    headers: [{ key: 'Cache-Control', value: 'public, max-age=3600' }],
  },
];

// Código corregido el 30 dic 2026: estaba escrito con dos letras O. Los enlaces viejos siguen llegando a la ficha.
nextConfig.redirects = async () => [{ source: '/producto/UUOO1', destination: '/producto/UU001', permanent: true }];

export default nextConfig;
