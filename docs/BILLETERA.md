# Billetera del celular: Gift Card y tarjeta de sellos

Diseño: `docs/superpowers/specs/2026-12-20-billetera-fidelidad-design.md`.

## Qué hay

- **`/tarjeta`**: alta en la tarjeta de sellos (nombre, celular, consentimiento). Con 6 sellos se gana 1 decant.
- **`/billetera/tarjeta/<id>/<firma>`** y **`/billetera/regalo/<id>/<firma>`**: página de cada pase con los botones
  «Agregar a Apple Wallet» / «Agregar a Google Wallet» (solo los que estén configurados).
- **Panel → Billetera**: buscar miembros, sumar sellos por ventas de Caja, canjear premios, ajustar, borrar datos,
  mandar una novedad por semana y reintentar avisos.
- **Panel → Gift Cards**: botón «Copiar enlace para la billetera»; el mensaje de WhatsApp ya lo incluye.
- Los pedidos web confirmados suman su sello solos (por el celular del pedido). Anular el pedido lo descuenta.

## Antes de desplegar

1. Aplicar la migración **`supabase/migrations/004_billetera.sql`** en la base de producción **antes** de empujar el
   código: confirmar y anular pedidos escribe en las tablas nuevas, y sin ellas esas operaciones fallan.
2. Cargar `WALLET_SECRET` en Coolify (variable de *runtime*, no de build). Sin ella todo queda apagado
   (páginas 404, sin botones) y los sellos se guardan igual. Generarla con `openssl rand -hex 32`.
   **No cambiarla después**: cambia todas las firmas y los enlaces ya enviados dejan de funcionar.

## Apple Wallet

Necesita la cuenta de desarrollador de Apple (USD 99 al año).

1. developer.apple.com → Certificates, IDs & Profiles → Identifiers → **Pass Type IDs** → crear
   `pass.store.aurafragancias.tarjeta` (o similar). Ese valor va en `APPLE_PASS_TYPE_ID`.
2. En ese Pass Type ID → **Create Certificate** con un CSR hecho en la Mac (Acceso a Llaveros → Asistente de
   certificados → Solicitar un certificado de una autoridad). Bajar el `.cer`, abrirlo en Llaveros y exportar
   certificado + clave como `.p12`.
3. Pasar a PEM:
   ```bash
   openssl pkcs12 -in pase.p12 -clcerts -nokeys -out pase-cert.pem -legacy
   openssl pkcs12 -in pase.p12 -nocerts -out pase-key.pem -legacy
   ```
4. Bajar el certificado intermedio **Apple WWDR G4** (apple.com/certificateauthority) y pasarlo a PEM:
   `openssl x509 -inform der -in AppleWWDRCAG4.cer -out wwdr.pem`.
5. Cargar en Coolify, en base64 de una línea (`base64 -i archivo.pem | tr -d '\n'`):
   - `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID` (Team ID de la cuenta, 10 caracteres)
   - `APPLE_PASS_CERT` (pase-cert.pem), `APPLE_PASS_KEY` (pase-key.pem), `APPLE_WWDR_CERT` (wwdr.pem)
   - `APPLE_PASS_KEY_PASSPHRASE` si la clave tiene frase.
6. Opcional: `WALLET_STORE_LAT` y `WALLET_STORE_LNG` (ubicación del local) para que la tarjeta aparezca sola en la
   pantalla bloqueada al estar cerca.

Los avisos salen por APNs (`api.push.apple.com`, puerto 443) con el mismo certificado. El certificado vence cada año:
renovarlo antes y cambiar las variables.

## Google Wallet

Gratis. Con la cuenta personal de Google.

1. pay.google.com/business/console → **Google Wallet API** → crear el emisor. El *Issuer ID* va en
   `GOOGLE_WALLET_ISSUER_ID`.
2. console.cloud.google.com → proyecto → activar **Google Wallet API** → IAM → **Cuentas de servicio** → crear una
   y bajar su clave JSON.
3. En la consola de Google Wallet → Usuarios → invitar el correo de la cuenta de servicio como *Desarrollador*.
4. Cargar en Coolify: `GOOGLE_WALLET_SA_EMAIL` (`client_email` del JSON) y `GOOGLE_WALLET_SA_KEY` (el
   `private_key` del JSON guardado como archivo `.pem` y pasado a base64 de una línea).
5. Hasta que Google apruebe el emisor, solo las cuentas de prueba que agregues en la consola pueden guardar pases.
   Pedir la publicación desde la consola cuando el primer pase se vea bien.

## Probar el primer pase

1. Abrir `/tarjeta`, anotarse con un celular propio y tocar «Agregar a Apple Wallet» o «Google Wallet».
2. En el panel → Billetera, buscar ese celular y sumar un sello (con un ajuste): en uno o dos minutos llega el aviso.
3. Con una Gift Card emitida: Panel → Gift Cards → «Copiar enlace para la billetera», abrirlo en el celular,
   guardarla y registrar un canje chico: el saldo se actualiza y avisa.

## Si los avisos quedan pendientes

Panel → Billetera muestra «Hay avisos sin mandar» con el último error y el botón **Reintentar**. Errores típicos:
certificado de Apple vencido o mal cargado, la cuenta de servicio de Google sin permiso en la consola de Wallet, o el
servidor sin salida a internet. Después de 10 intentos fallidos una fila deja de reintentarse sola.

## Pruebas

```bash
npm run test:loyalty
npm run test:wallet
npm run test:db
```

`test:db` usa Docker o el servidor; con un Postgres propio: `TEST_DATABASE_URL=postgres://… node --test scripts/test-supabase.mjs`.
