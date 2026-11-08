/**
 * JSON para un <script type="application/ld+json">.
 * Escapa "<" para que ningún dato (por ejemplo un nombre de producto con "</script>")
 * pueda cerrar la etiqueta y meter HTML en la página.
 */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
