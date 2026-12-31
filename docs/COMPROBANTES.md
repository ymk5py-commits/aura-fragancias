# Comprobantes de transferencia

Los clientes adjuntan una foto o un PDF de su transferencia, sin cuenta. El archivo tiene datos bancarios, así que solo lo ve una administradora.

## Cómo funciona

1. El checkout guarda el pedido y recién después manda el archivo a `POST /api/receipt`, con el id de fila del pedido (128 bits al azar) en la cabecera `x-aura-order`.
2. El servidor comprueba que ese pedido exista, esté pendiente, tenga menos de 30 minutos y no tenga comprobante. Si no, ni lee el archivo.
3. Revisa el contenido (`src/lib/server/receiptFile.ts`): hasta 5 MB; JPG, PNG, WebP o PDF según los primeros bytes. Las imágenes se dibujan de nuevo como JPG, sin metadatos. Los PDF con código, adjuntos o contraseña se rechazan.
4. Lo guarda en la carpeta privada `comprobantes` con un nombre que elige el servidor y anota la ruta en `orders.receipt_path`.
5. El panel lo muestra con direcciones que vencen en 1 hora; el PDF se descarga, no se abre.

Si algo falla, el pedido sale igual, el cliente manda el comprobante por WhatsApp y queda una alerta en el panel.

Topes: 8 envíos cada 10 minutos por conexión, 60 por hora en toda la tienda y 6 a la vez.

**Lo que no hay:** antivirus. La revisión de PDF busca lo que un comprobante nunca lleva; no reconoce virus. Tampoco hay borrado automático por antigüedad.

## Publicar (en este orden)

1. Aplicar `supabase/migrations/010_comprobantes_privados.sql`. La tienda publicada sigue funcionando igual.
2. Publicar la tienda. Usa `SUPABASE_SERVICE_ROLE_KEY`, que ya está en Coolify.
3. Hacer un pedido de prueba con foto y verlo en el panel. Borrar el pedido.
4. Aplicar `supabase/migrations/011_cerrar_comprobantes.sql`. Desde acá los enlaces públicos viejos dejan de abrir, también los que quedaron en chats de WhatsApp.
5. Comprobar que un enlace viejo ya no abre y que los pedidos viejos muestran su comprobante en el panel. Cloudflare puede tener copias por un rato: si hace falta, purgar `db.aurafragancias.store`.

Para volver atrás: publicar la versión anterior, poner la carpeta en pública y crear de nuevo las políticas de `002_storage.sql` y la de `orders` de `010`.

## Pruebas

- `npm run test:receipts`: revisión de archivos y asociación al pedido.
- `npm run test:db`: permisos de la carpeta y de los pedidos.
