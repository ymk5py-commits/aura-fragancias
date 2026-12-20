# Billetera del celular: Gift Card y tarjeta de sellos Äura

Fecha: 20 dic 2026 · Aprobado por Croman en el chat («Ok hace todo»).

## Por qué

Croman vio a Racha (racha.me, servicio pago): una tarjeta de sellos que el cliente guarda en Apple Wallet y que
le muestra avisos en la pantalla bloqueada sin pasar por WhatsApp. Quiere lo mismo para Äura, hecho en casa y
sin pagar una suscripción: que la Gift Card viva en la billetera del celular, sumar una tarjeta de fidelidad, y
poder mandar promos que lleguen a la pantalla bloqueada. Lo quiere porque es innovador para la marca y trae
clientes de vuelta sin gastar en pauta ni en mensajes de WhatsApp.

## Objetivos

1. **Gift Card en la billetera.** Cada Gift Card emitida tiene un enlace para guardarla en Apple Wallet o
   Google Wallet. Muestra el monto, el saldo, el vencimiento, para quién es y un QR con el código de canje.
   Cuando se registra un canje en el panel, el saldo cambia en el celular y llega un aviso.
2. **Tarjeta de sellos Äura.** El cliente se anota en `/tarjeta` (nombre, celular, consentimiento) y guarda la
   tarjeta en su billetera. Gana un sello por cada pedido web confirmado que trae perfumes (automático, por el
   celular del pedido) y por cada venta en el local o por WhatsApp (el admin lo suma desde el panel). Con
   **6 sellos gana 1 decant de regalo**. Cada sello y cada premio llegan como aviso.
3. **Promos a la pantalla bloqueada.** Desde el panel, el admin escribe una novedad corta y la manda a todos
   los que tienen la tarjeta de sellos guardada. Como máximo una por semana.

## Lo que no es (no-objetivos)

- No es un sistema de puntos por monto ni de niveles. Sellos por compra, nada más.
- No reemplaza los PDF de Gift Card ni los avisos de WhatsApp de pedidos: los suma.
- No hay app propia ni cuenta de cliente con contraseña.
- No se envían promos por correo ni por SMS.

## Qué lo haría un fracaso aunque funcione (anti-objetivos)

- Que un cliente pueda ver la tarjeta, el nombre o los sellos de otro escribiendo un celular ajeno.
- Que alguien pueda sumarse sellos solo, o canjear un premio sin el admin.
- Que se duplique un sello por reintentar o por confirmar dos veces el mismo pedido.
- Que las promos se usen tanto que la gente borre la tarjeta (de ahí el tope semanal).
- Que una clave de Apple o de Google termine en git: **el repo es público**.

## Limitaciones

- **Apple Wallet exige la cuenta de desarrollador de Apple** (USD 99 al año) para tener un Pass Type ID y su
  certificado. Hoy Croman no la tiene. Todo lo de Apple se construye y se prueba con un certificado de prueba
  generado en las pruebas, pero en producción queda apagado (sin botón) hasta que estén las variables.
- **Google Wallet** es gratis: necesita una cuenta de emisor (Google Pay & Wallet Console) y una cuenta de
  servicio de Google Cloud con su clave. La crea Croman con `ymk5py@gmail.com`. Sin esas variables, apagado.
- Google limita los avisos que suenan: 3 mensajes con notificación por pase cada 24 h. El tope semanal está
  muy por debajo.
- Stack existente: Next.js 16 (App Router), Postgres del Supabase propio con transacciones en
  `src/lib/server/adminOps.ts`, panel con `requireAdmin`, despliegue por Coolify al empujar a `main`.
- Textos de promos: la ley de Paraguay no deja nombrar marcas de la competencia. El panel lo recuerda al lado
  del campo; no se filtra automáticamente.
- Datos personales (Ley 6534/2020): solo se guarda nombre, celular y consentimiento con fecha. Quien borra la
  tarjeta de su billetera deja de recibir avisos.

## Enfoques considerados

1. **Pagar Racha u otro servicio** (Loopy, PassKit, etc.). Rápido, pero cuesta todos los meses, los datos
   quedan afuera y no se conecta con los pedidos ni con las Gift Cards que ya existen. Descartado.
2. **Servicio aparte para la billetera** (un proyecto nuevo en el GMKtec). Separa responsabilidades, pero
   duplica la conexión a la base, el acceso al panel y el despliegue, y los sellos automáticos necesitarían
   leer los pedidos de otra app. Descartado.
3. **Dentro de la web de Äura (elegido).** Las Gift Cards, los pedidos, el panel y la base ya están ahí. Los
   sellos automáticos se suman dentro de la misma transacción que confirma el pedido. Librería
   `passkit-generator` (MIT) para firmar los pases de Apple y la API REST de Google Wallet con `jose` (ya
   instalada) para firmar. Croman eligió este camino al aprobar el diseño.

## Diseño

### Datos (migración `supabase/migrations/004_billetera.sql`)

Tablas nuevas, con RLS activado y **sin políticas** (solo el servidor las toca, como las de WhatsApp):

- `loyalty_members`: `id` (texto aleatorio, 32 hex, es el número de serie del pase), `name`, `phone`
  (normalizado con `normalizePhone`, **único**), `stamps` (0–5), `rewards_available` (≥ 0),
  `rewards_redeemed` (≥ 0), `consent_at`, `created_at`, `updated_at`.
- `loyalty_events`: `id` (identificador de operación, clave primaria, hace idempotente cada movimiento),
  `member_id`, `kind` (`pedido-web`, `venta`, `premio-canjeado`, `pedido-anulado`, `ajuste`), `reference`, `delta`
  (+1, −1 o 0), `stamps_after`, `rewards_after`, `created_at`.
- `loyalty_stamp_sources`: una fila por origen que da sello (`source` = `pedido:<orderId>` o `venta:<salesId>`,
  clave primaria), `member_id`, `active` (boolean), `updated_at`. Es lo que impide los sellos duplicados: un
  origen da como mucho un sello vigente, sin importar cuántas veces se confirme, se anule o se reabra.
- `wallet_registrations` (Apple): `device_id`, `pass_type_id`, `serial`, `push_token`, `created_at`;
  clave primaria (`device_id`, `pass_type_id`, `serial`).
- `wallet_passes`: `serial`, `kind` (`loyalty` | `gift`), `updated_at`: la fecha que Apple consulta para saber
  qué pases cambiaron. Se toca dentro de la misma transacción que cambia sellos o saldo.
- `wallet_outbox`: avisos pendientes de mandar (`id`, `serial`, `kind`, `created_at`, `attempts`,
  `last_error`, `done_at`). Se inserta en la transacción; se procesa después del commit.
- `wallet_promos`: `id`, `title` (≤ 40), `body` (≤ 140), `created_at`, `created_by`, `recipients`.

### Reglas de la tarjeta de sellos (`src/lib/loyalty.ts`, lógica pura con pruebas)

- Meta: `LOYALTY_GOAL = 6`. Premio: `LOYALTY_REWARD = '1 decant de regalo'`. Son constantes del código: para
  cambiarlas se edita y se despliega.
- Sumar un sello: `stamps + 1`; si llega a 6, `stamps = 0` y `rewards_available + 1`.
- Anular un pedido que ya dio sello: se deshace el sello. Si `stamps > 0`, `stamps − 1`; si es 0 y hay un premio
  sin canjear, `rewards_available − 1` y `stamps = 5`; si el premio ya se canjeó, no se toca nada y se registra.
- Canjear premio: solo el admin, solo si `rewards_available > 0`.
- Un pedido web da sello si se confirma, tiene al menos un ítem que no es Gift Card, y su celular normalizado
  coincide con un miembro **en el momento de confirmarlo** (por eso una transferencia que se confirma días
  después igual cuenta si el cliente ya se anotó). No hay sellos retroactivos de pedidos confirmados antes.
- El sello sigue el estado del pedido: confirmar lo activa, anular lo desactiva, reabrir y volver a confirmar lo
  activa otra vez. Cada cambio de `active` deja un evento con su `delta`; si el origen ya está en ese estado, no
  pasa nada. *(Decisión del diseño tras la revisión.)*
- Sello manual: solo desde una venta existente de Caja (`sales.id`) que no venga de la web (`source_order_id`
  vacío) y no esté anulada. Un sello por venta (origen `venta:<id>`). El panel avisa, sin bloquear, si el celular
  de la venta no coincide con el del miembro. Anular la venta en Caja no lo descuenta solo; se corrige con
  «Ajustar −1» en el panel. *(Decisión del diseño tras la revisión.)*

### Identidad de los pases y enlaces

- Número de serie: el `id` del miembro, o el `id` de la Gift Card.
- Token de Apple de cada pase y firma de los enlaces: `HMAC-SHA256(WALLET_SECRET, tipo + ':' + serial)`,
  comparados en tiempo constante. No se guardan tokens en la base.
- Enlace de la Gift Card: `/billetera/regalo/<id>/<firma>`. Enlace de la tarjeta: `/billetera/tarjeta/<id>/<firma>`.
  La página muestra la tarjeta y los botones «Agregar a Apple Wallet» / «Agregar a Google Wallet» (solo los que
  estén configurados). Sin firma válida: 404.
- El código de canje de la Gift Card solo aparece en el QR del pase y en la página firmada, como ya pasa con el PDF.
  Hay un solo pase por Gift Card: quien compra reenvía el enlace a quien la recibe, igual que con el PDF. Quien tiene
  el enlace tiene el código.

### Alta en la tarjeta (`/tarjeta`)

- Formulario: nombre, celular, casilla «Acepto recibir novedades de Äura en mi billetera» (obligatoria) y
  botón. Valida con las funciones de `validation.ts`.
- Si el celular es nuevo: crea el miembro y lleva a su enlace firmado.
- Si el celular ya existe: **no muestra nada del otro miembro**. Dice «Ese celular ya tiene tarjeta. Escribinos
  por WhatsApp y te la reenviamos», con el botón de WhatsApp de la tienda.
- Límite: 5 altas por IP cada hora (en memoria) además de lo que ya hace Cloudflare.

### Panel (`/admin`, sección nueva «Billetera»)

- Resumen: miembros, premios por canjear, pases instalados en Apple (registros) y avisos pendientes.
- Buscar miembro por celular o nombre. Ver sellos y movimientos.
  Botones: **Sumar sello** (pide número de venta como referencia; idempotente por identificador de
  operación, como el canje de Gift Card), **Canjear premio**, **Copiar enlace de la tarjeta** y **Abrir WhatsApp**
  con el enlace en el texto.
- **Mandar novedad**: título y texto, con contador de caracteres y el recordatorio legal. Bloqueado si ya se
  mandó una en los últimos 7 días (se controla en el servidor). Muestra a cuántos llegó.
- **Avisos pendientes**: si quedaron avisos sin mandar, un botón «Reintentar».
- **Borrar miembro** (cuando el cliente lo pide, Ley 6534): borra el miembro, sus orígenes de sello y sus
  registros de Apple; los eventos quedan sin nombre ni celular, solo con el id. En Google el objeto pasa a
  `EXPIRED`. Pide confirmación escrita (escribir el celular). *(Decisión del diseño tras la revisión.)*
- En la sección Gift Cards actual: botón **Copiar enlace para la billetera**, y el mensaje de WhatsApp que ya se
  arma suma ese enlace.
- Operaciones nuevas en `ADMIN_OPERATIONS` (con `requireAdmin` y transacción): `loyalty-stamp`,
  `loyalty-redeem`, `loyalty-adjust`, `loyalty-delete`, `wallet-promo`, `wallet-retry`.

### Sellos automáticos

`confirmOrderAndRecordSale` suma el sello dentro de su transacción (evento `web_<orderId>`, `on conflict do
nothing`). `cancelOrderAndSale` lo deshace con el evento `anula_<orderId>`. Ambos tocan `wallet_passes` y
encolan un aviso.

### Apple Wallet

- Pase tipo `storeCard`, firmado con `passkit-generator` usando certificados de las variables de entorno.
- Diseño con la marca: fondo vino de Äura, texto marfil, logo `public/logo.svg` convertido a PNG en 1x/2x/3x
  (generado una vez con un script y guardado en `public/wallet/`), franja con los sellos dibujados.
- Campos con `changeMessage`, para que el cambio suene en la pantalla bloqueada: sellos («Ya tenés %@ sellos»),
  premios («¡Ganaste un decant! %@»), saldo de Gift Card («Tu saldo ahora es %@») y un campo al dorso «Novedad»
  («%@») que usan las promos.
- Opcional: `locations` con la ubicación del local si existen `WALLET_STORE_LAT`/`WALLET_STORE_LNG`, para que el
  pase aparezca solo al estar cerca.
- Servicio web (`webServiceURL = SITE + '/api/wallet/apple'`), según la especificación de Apple:
  registrar y dar de baja dispositivo, listar series cambiadas desde una fecha, entregar el pase actualizado
  y recibir registros de error (solo se escriben en consola, recortados).
- Avisos: HTTP/2 a APNs (`api.push.apple.com`) con el mismo certificado del pase, tema = Pass Type ID, cuerpo
  vacío. Un token que responde 410 se borra.

### Google Wallet

- Clases `loyaltyClass` y `giftCardClass` (una de cada una, se crean o actualizan solas la primera vez) y objetos
  por miembro o por Gift Card. Ids: `<issuer>.aura-sellos-<serial>` y `<issuer>.aura-regalo-<serial>`.
- Botón «Agregar a Google Wallet»: enlace `https://pay.google.com/gp/v/save/<jwt>` con el JWT firmado RS256 por
  la cuenta de servicio, usando `jose`.
- Cambios: `PATCH` del objeto con un token OAuth de la cuenta de servicio (`jose` + intercambio JWT bearer).
- Promos: `addMessage` con `messageType: TEXT_AND_NOTIFY` a cada objeto de la tarjeta de sellos. El objeto va
  dentro del JWT del botón, así que Google lo crea recién cuando el cliente lo guarda: los objetos que existen son
  los guardados. Se intenta con cada miembro y un 404 se cuenta como «no guardado». «A cuántos llegó» = registros
  de Apple + objetos de Google que respondieron bien. *(Decisión del diseño tras la revisión.)*

### Avisos después del commit

Cada operación que cambia un pase inserta una fila en `wallet_outbox` dentro de la transacción. Después del
commit, la ruta procesa esas filas (Apple: push a cada dispositivo; Google: patch del objeto). Lo que falla queda
con `attempts + 1` y `last_error` recortado; el panel lo muestra y se reintenta con el botón. Si el envío falla,
la operación del panel igual sale bien (los datos ya están guardados).

### Variables de entorno (solo en Coolify, nunca en git)

`WALLET_SECRET` (obligatoria para todo esto; sin ella la billetera queda apagada), `APPLE_PASS_TYPE_ID`,
`APPLE_TEAM_ID`, `APPLE_PASS_CERT`, `APPLE_PASS_KEY`, `APPLE_PASS_KEY_PASSPHRASE`, `APPLE_WWDR_CERT` (PEM en
base64), `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SA_EMAIL`, `GOOGLE_WALLET_SA_KEY` (PEM en base64),
`WALLET_STORE_LAT`, `WALLET_STORE_LNG` (opcionales). `docs/BILLETERA.md` explica cómo sacar cada una.

### Seguridad (OWASP / estándar Croman)

- Las rutas de la billetera nunca devuelven datos sin firma o token válidos; los errores no dicen si un serial existe.
- Todas las consultas con parámetros; tamaños máximos en cuerpos y campos; límite de altas por IP.
- Ningún secreto en respuestas ni en registros. El registro de errores de Apple se recorta y no se guarda.
- Dependencia nueva única: `passkit-generator` (MIT); se revisa su código y su `npm audit` antes de sumarla.

## Pruebas

- Lógica pura (`node --test`, como las pruebas actuales): reglas de sellos, firmas y tokens, armado del JSON del
  pase de Apple y de los objetos de Google, validación del alta.
- Servicio web de Apple: rutas con una base falsa; un pase firmado de punta a punta con un certificado
  autofirmado generado en la prueba.
- Base (`supabase/tests/run.sh`, Postgres desechable): la migración aplica, restricciones, sello idempotente al
  confirmar dos veces, sello deshecho al anular, tope semanal de promos.
- Revisión en celular y escritorio de `/tarjeta`, las páginas `/billetera/...` y la sección del panel.
- No se prueba contra los servidores reales de Apple ni de Google hasta que Croman cargue sus claves.

## Lo que queda a criterio de quien lo construye

Nombres internos de archivos y componentes, el armado visual exacto del pase dentro de la marca y la forma del
límite por IP.
