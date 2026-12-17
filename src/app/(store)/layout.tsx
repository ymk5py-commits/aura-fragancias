import Script from 'next/script';
import StoreChrome from '../../components/StoreChrome';

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <StoreChrome>
      {children}
      {/* Asistente de ventas (aura-agente). Carga diferida: no bloquea la tienda. */}
      <Script
        src="https://aura-agente.pautik.app/static/widget.js"
        strategy="lazyOnload"
        data-titulo="Asistente de Äura"
      />
    </StoreChrome>
  );
}
