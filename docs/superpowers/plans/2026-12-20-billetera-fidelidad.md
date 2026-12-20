# Billetera del celular (Gift Card + tarjeta de sellos) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la Gift Card y una tarjeta de sellos Äura se guarden en Apple Wallet y Google Wallet, se actualicen solas y reciban promos en la pantalla bloqueada.

**Architecture:** Todo dentro de la web de Äura. Reglas puras en `src/lib/loyalty.ts`; transacciones en `src/lib/server/loyaltyOps.ts` (mismo estilo que `adminOps.ts`); firma de pases y servicio web de Apple con `passkit-generator`; Google Wallet por REST con `jose`; avisos por una cola (`wallet_outbox`) que se vacía después del commit.

**Tech Stack:** Next.js 16 App Router, Postgres (Supabase propio, `pg`), `passkit-generator` 3.7.1 (MIT), `jose`, `node:http2`, `sharp` (ya instalado), pruebas con `node --test` + `scripts/lib/load-ts.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-20-billetera-fidelidad-design.md`

## Global Constraints

- Meta `LOYALTY_GOAL = 6`; premio `LOYALTY_REWARD = '1 decant de regalo'`.
- Promos: título ≤ 40, texto ≤ 140, como máximo 1 cada 7 días (controlado en el servidor).
- Alta: 5 por IP por hora. Celular normalizado con `normalizePhone` de `src/lib/validation.ts`, único por miembro.
- Tokens y firmas: `HMAC-SHA256(WALLET_SECRET, tipo + ':' + serial)` en hex, comparados con `timingSafeEqual`. Tipos: `loyalty`, `gift`.
- Sin `WALLET_SECRET` todo lo de la billetera queda apagado (páginas 404, sin botones). Sin variables de Apple no hay botón de Apple; lo mismo con Google.
- Tablas nuevas con RLS activado y sin políticas (solo `service_role`/servidor).
- Ninguna clave en git (el repo es público). Ningún secreto en respuestas ni registros.
- Textos en español rioplatense, como el resto de la web. Las promos muestran el aviso: «No nombres marcas ni modelos de otras empresas (ley de Paraguay)».
- Errores hacia afuera nunca dicen si un serial o un celular existe, salvo el mensaje acordado del alta repetida.

## Review Focus

1. Confirmar dos veces el mismo pedido, o confirmar → anular → reabrir → confirmar: el miembro termina con exactamente 1 sello vigente por ese pedido.
2. Pedido de solo Gift Card, o con celular que no es de ningún miembro: no suma sello y la confirmación sigue funcionando igual que hoy.
3. Alta con un celular ya anotado escrito de otra forma (`+595 981…`, `0981 …`): se reconoce como repetido y no muestra datos del otro miembro.
4. Apple o Google caídos al confirmar un pedido o canjear: la operación del panel responde bien y el aviso queda pendiente con su error.
5. Enlace `/billetera/...` con firma cambiada en un carácter, o serial inexistente: 404 idéntico en los dos casos.

---

### Task 1: Reglas de sellos (lógica pura)

**Files:**
- Create: `src/lib/loyalty.ts`
- Test: `scripts/test-loyalty.mjs`
- Modify: `package.json` (script `"test:loyalty": "node --test scripts/test-loyalty.mjs"`)

**Interfaces:**
- Produces:
  - `LOYALTY_GOAL = 6`, `LOYALTY_REWARD = '1 decant de regalo'`
  - `type LoyaltyState = { stamps: number; rewardsAvailable: number; rewardsRedeemed: number }`
  - `addStamp(s: LoyaltyState): LoyaltyState`
  - `removeStamp(s: LoyaltyState): { state: LoyaltyState; changed: boolean }`
  - `redeemReward(s: LoyaltyState): LoyaltyState` (lanza `Error('No hay premios para canjear.')` si `rewardsAvailable === 0`)
  - `orderEarnsStamp(order: Pick<Order, 'items'>): boolean` (hay al menos un ítem que no es Gift Card, usa `isGiftCard`)
  - `validatePromo(title: string, body: string): string | null`
  - `PROMO_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000`

- [ ] **Step 1: Escribir las pruebas que fallan**

```js
test('6 sellos dan un premio y vuelven a cero', () => {
  let s = { stamps: 0, rewardsAvailable: 0, rewardsRedeemed: 0 };
  for (let i = 0; i < 6; i++) s = loyalty.addStamp(s);
  assert.deepEqual(s, { stamps: 0, rewardsAvailable: 1, rewardsRedeemed: 0 });
});
test('quitar sello con 0 sellos y premio sin canjear devuelve 5 sellos', () => {
  assert.deepEqual(loyalty.removeStamp({ stamps: 0, rewardsAvailable: 1, rewardsRedeemed: 0 }), { state: { stamps: 5, rewardsAvailable: 0, rewardsRedeemed: 0 }, changed: true });
});
test('quitar sello sin sellos ni premios no cambia nada', () => {
  assert.equal(loyalty.removeStamp({ stamps: 0, rewardsAvailable: 0, rewardsRedeemed: 2 }).changed, false);
});
test('canjear sin premio falla', () => assert.throws(() => loyalty.redeemReward({ stamps: 3, rewardsAvailable: 0, rewardsRedeemed: 0 }), /No hay premios/));
test('pedido de solo Gift Card no da sello', () => {
  assert.equal(loyalty.orderEarnsStamp({ items: [{ code: 'GIFT-CARD' }] }), false);
  assert.equal(loyalty.orderEarnsStamp({ items: [{ code: 'GIFT-CARD' }, { code: 'A01' }] }), true);
});
test('promo: título 1–40 y texto 1–140', () => {
  assert.equal(loyalty.validatePromo('Hola', 'Texto'), null);
  assert.match(loyalty.validatePromo('x'.repeat(41), 'ok'), /40/);
  assert.match(loyalty.validatePromo('ok', 'x'.repeat(141)), /140/);
  assert.match(loyalty.validatePromo(' ', 'ok'), /título/);
});
```

- [ ] **Step 2:** `node --test scripts/test-loyalty.mjs` → FAIL (`No encuentro`/funciones no definidas).
- [ ] **Step 3:** Implementar `src/lib/loyalty.ts` con las firmas de arriba (funciones puras, sin mutar la entrada).
- [ ] **Step 4:** `node --test scripts/test-loyalty.mjs` → PASS.
- [ ] **Step 5:** Commit `feat(billetera): reglas de la tarjeta de sellos`.

### Task 2: Base de datos y transacciones de sellos

**Files:**
- Create: `supabase/migrations/004_billetera.sql`, `src/lib/server/loyaltyOps.ts`
- Modify: `src/lib/server/adminOps.ts` (llamar a los sellos dentro de `confirmOrderAndRecordSale` y `cancelOrderAndSale`; registrar operaciones nuevas), `scripts/test-supabase.mjs` (cargar `004` en `before`; pruebas nuevas al final)

**Interfaces:**
- Consumes: Task 1.
- Produces (todas reciben `client: PoolClient` primero, como `adminOps`):
  - `memberFromRow(row): LoyaltyMember` con `type LoyaltyMember = { id; name; phone; stamps; rewardsAvailable; rewardsRedeemed; consentAt: string; createdAt: string; updatedAt: string }`
  - `setSourceStamp(client, { memberId, source, active, kind, reference, eventId }): Promise<boolean>` (true si cambió algo)
  - `stampForOrder(client, order: Order, active: boolean): Promise<void>` (busca miembro por `normalizePhone(order.phone)`, usa origen `pedido:<id>`, `eventId = pedido:<id>:<n>` con n = cantidad de eventos previos de ese origen)
  - Operaciones de panel: `loyaltyStamp(client, { memberId, saleId, operationId })`, `loyaltyRedeem(client, { memberId, operationId })`, `loyaltyAdjust(client, { memberId, delta: 1 | -1, reason, operationId })`, `loyaltyDelete(client, { memberId, confirmPhone })`, `walletPromo(client, { title, body, adminId }) → { promoId }`
  - `touchPass(client, kind: 'loyalty' | 'gift', serial: string)`: actualiza `wallet_passes.updated_at` e inserta en `wallet_outbox`.
  - `createMember(client, { name, phone, now }) → { id } | { exists: true }`
- Tablas: las del spec (`loyalty_members`, `loyalty_events` con `delta`, `loyalty_stamp_sources`, `wallet_registrations`, `wallet_passes`, `wallet_outbox`, `wallet_promos`). `loyalty_members.id` con check `^[a-f0-9]{32}$`; `stamps between 0 and 5`; `phone` único con check `^09[6-9][0-9]{7}$`. Ninguna política RLS.
- `redeemGiftCard` llama a `touchPass(client, 'gift', id)`.

- [ ] **Step 1: Pruebas que fallan** (en `scripts/test-supabase.mjs`):
  - `billetera: confirmar dos veces el mismo pedido da un solo sello` (miembro con celular `0981123456`; `confirm-order` dos veces; `stamps === 1`, un evento).
  - `billetera: confirmar, anular, reabrir y confirmar deja 1 sello vigente` (eventos con delta +1, −1, +1; `stamps === 1`).
  - `billetera: pedido de solo Gift Card o de celular ajeno no suma sello y confirma igual`.
  - `billetera: sello manual pide una venta existente, no web y no anulada; una sola vez por venta` (rechaza id inexistente, venta con `source_order_id`, venta anulada; segundo intento sobre la misma venta con otro `operationId` → sin cambios).
  - `billetera: el sexto sello da premio y canjearlo lo descuenta`.
  - `billetera: segunda promo en 7 días se rechaza` (`/una novedad por semana/`).
  - `billetera: borrar miembro exige el celular y deja eventos sin datos personales`.
  - `billetera: anon y usuario común no leen ninguna tabla nueva` (`select` da 0 filas o error RLS).
  - `billetera: canje de Gift Card encola un aviso` (`wallet_outbox` tiene la fila).
- [ ] **Step 2:** `npm run test:db` → FAIL en las pruebas nuevas.
- [ ] **Step 3:** Escribir la migración y `loyaltyOps.ts`. Bloqueos: `lock(client, 'loyalty:' + memberId)` antes de leer el miembro con `for update`. Mensajes de error exactos: `'Esa venta no existe o está anulada.'`, `'Las ventas web suman el sello solas al confirmar el pedido.'`, `'Ya mandaste una novedad esta semana. La próxima se habilita el <fecha>.'` (el texto de prueba busca `una novedad`), `'El celular no coincide. No se borró nada.'`.
- [ ] **Step 4:** Registrar en `ADMIN_OPERATIONS`: `'loyalty-stamp'`, `'loyalty-redeem'`, `'loyalty-adjust'`, `'loyalty-delete'`, `'wallet-promo'`. `walletPromo` recibe `adminId` del servidor (ver Task 7), nunca del cuerpo.
- [ ] **Step 5:** `npm run test:db` → PASS (todo, incluidas las pruebas viejas).
- [ ] **Step 6:** Commit `feat(billetera): tablas y transacciones de sellos`.

### Task 3: Firmas, configuración y enlaces

**Files:**
- Create: `src/lib/server/walletConfig.ts`
- Test: `scripts/test-wallet.mjs` (+ script `"test:wallet"` en `package.json`)

**Interfaces:**
- Produces:
  - `type PassKind = 'loyalty' | 'gift'`
  - `walletEnabled(): { any: boolean; apple: boolean; google: boolean }` (lee env en cada llamada)
  - `passToken(kind: PassKind, serial: string): string` (hex 64)
  - `verifyPassToken(kind: PassKind, serial: string, token: string): boolean`
  - `walletLink(kind: PassKind, serial: string): string` → `${SITE}/billetera/${kind === 'gift' ? 'regalo' : 'tarjeta'}/${serial}/${passToken(...)}`
  - `appleConfig(): { passTypeId; teamId; cert: string; key: string; passphrase?: string; wwdr: string } | null` (PEM decodificados de base64)
  - `googleConfig(): { issuerId; email; key: string } | null`

- [ ] **Step 1: Pruebas que fallan:** token estable para la misma entrada; distinto con otro `kind` o serial; `verifyPassToken` falla con un carácter cambiado y con largo distinto (sin lanzar); sin `WALLET_SECRET` → `walletEnabled().any === false` y `passToken` lanza; `appleConfig()` es `null` si falta cualquiera de las 5 obligatorias.
- [ ] **Step 2:** `npm run test:wallet` → FAIL.
- [ ] **Step 3:** Implementar con `node:crypto` (`createHmac`, `timingSafeEqual`).
- [ ] **Step 4:** `npm run test:wallet` → PASS.
- [ ] **Step 5:** Commit `feat(billetera): firmas y configuración`.

### Task 4: Pase de Apple

**Files:**
- Create: `src/lib/server/applePass.ts`, `scripts/wallet-assets.mjs`, `public/wallet/` (PNG generados: `icon.png` 29, `icon@2x.png` 58, `icon@3x.png` 87, `logo.png` 160×50, `logo@2x.png`, `logo@3x.png`, y `strip-<n>.png`/`@2x`/`@3x` para n = 0…6 sellos, 375×123 en 1x)
- Modify: `package.json` (dependencia `passkit-generator@3.7.1` exacta)
- Test: `scripts/test-wallet.mjs`

**Interfaces:**
- Consumes: Task 1 (`LoyaltyState`, `LOYALTY_GOAL`, `LOYALTY_REWARD`), Task 2 (`LoyaltyMember`), Task 3 (`appleConfig`, `passToken`), `GiftCard` y `giftCardState` de `src/lib/giftCards.ts`.
- Produces:
  - `loyaltyPassJson(member: LoyaltyMember, promo?: { title: string; body: string }): Record<string, unknown>` (contenido de `pass.json` sin certificados, para probar)
  - `giftPassJson(card: GiftCard): Record<string, unknown>`
  - `buildApplePass(kind: PassKind, data: LoyaltyMember | GiftCard, promo?): Promise<Buffer>`
- Valores fijos: `formatVersion: 1`, `organizationName: 'Äura Fragancias'`, `storeCard`, colores `backgroundColor: 'rgb(92, 26, 43)'`, `foregroundColor: 'rgb(250, 246, 240)'`, `labelColor: 'rgb(214, 186, 140)'` (ajustar a `aura-wine`/`aura-ivory` de `globals.css` si difieren), `webServiceURL: SITE + '/api/wallet/apple'`, `authenticationToken: passToken(kind, serial)`, `barcodes` QR con el serial (sellos) o el código de canje (Gift Card).
- `changeMessage`: sellos `'Ya tenés %@ sellos'`, premios `'¡Ganaste un decant! Premios: %@'`, saldo `'Tu saldo ahora es %@'`, dorso `novedad` `'%@'`.
- `locations` solo si existen `WALLET_STORE_LAT` y `WALLET_STORE_LNG`.

- [ ] **Step 1: Pruebas que fallan:** `loyaltyPassJson` con 4 sellos trae el campo `sellos` = `'4 de 6'` con su `changeMessage`; con promo trae `backFields` `novedad`; `giftPassJson` trae `saldo` formateado `Gs. 150.000`, `vence` y el QR con `card.code`; Gift Card vencida o anulada trae `voided: true`; sin `WALLET_STORE_LAT` no hay `locations`; `buildApplePass` con un certificado autofirmado generado en la prueba con `node-forge` devuelve un zip cuyo `manifest.json` lista `pass.json` e `icon.png` y que trae `signature`.
- [ ] **Step 2:** `npm run test:wallet` → FAIL.
- [ ] **Step 3:** `npm install --save-exact passkit-generator@3.7.1` (ya revisado: sin scripts de instalación ni llamadas de red) y `npm audit --omit=dev`; implementar. `scripts/wallet-assets.mjs` dibuja con `sharp` a partir de `public/logo.svg` y círculos SVG para los sellos; correrlo una vez y commitear los PNG.
- [ ] **Step 4:** `npm run test:wallet` → PASS; `npx tsc --noEmit` → sin errores.
- [ ] **Step 5:** Commit `feat(billetera): pase de Apple Wallet`.

### Task 5: Servicio web de Apple y avisos APNs

**Files:**
- Create: `src/app/api/wallet/apple/v1/[...ruta]/route.ts`, `src/lib/server/appleService.ts`, `src/lib/server/apns.ts`
- Test: `scripts/test-wallet.mjs`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  - `appleService.handle(method: string, parts: string[], headers: Headers, body: string, db: WalletStore): Promise<{ status: number; body?: string | Buffer; headers?: Record<string, string> }>` (lógica separada de la ruta para probarla con una base falsa)
  - `type WalletStore = { register(dev, type, serial, push): Promise<boolean /*nuevo*/>; unregister(dev, type, serial): Promise<void>; serialsSince(dev, type, since?: string): Promise<{ serials: string[]; lastUpdated: string }>; loadPass(kind, serial): Promise<LoyaltyMember | GiftCard | null>; pushTokens(type, serial): Promise<string[]>; dropToken(token): Promise<void> }` y `pgWalletStore(pool)`
  - `sendApplePush(tokens: string[], cfg = appleConfig()): Promise<{ sent: number; gone: string[]; failed: number }>`
- Rutas (spec de Apple): `POST|DELETE devices/:dev/registrations/:type/:serial` (201 nuevo / 200 existente / 200 borrado), `GET devices/:dev/registrations/:type?passesUpdatedSince=` (200 o 204), `GET passes/:type/:serial` (200 `application/vnd.apple.pkpass` con `Last-Modified`), `POST log` (200, recorta a 2.000 caracteres y escribe con `console.warn`). Autorización: cabecera `Authorization: ApplePass <token>` verificada con `verifyPassToken`; el tipo debe ser `appleConfig().passTypeId`. Sin token válido → 401 sin cuerpo. Kind por prefijo: serial de 32 hex = `loyalty`; el resto = `gift`.
- `apns.ts`: `http2.connect('https://api.push.apple.com')` con `cert`/`key` del pase, `:path /3/device/<token>`, `apns-topic: passTypeId`, cuerpo `{}` (así lo pide Apple Wallet). 200 → enviado; 410 → `gone` (se borra el token); otro estado → `failed`.

- [ ] **Step 1: Pruebas que fallan** (con `WalletStore` en memoria): registro nuevo 201 y repetido 200; token incorrecto 401; tipo de pase ajeno 401; `serialsSince` sin cambios 204; pase actualizado devuelve `Last-Modified`; `log` largo se recorta; `sendApplePush` con un servidor `http2` local que responde 200 a uno y 410 a otro → `{ sent: 1, gone: [token2] }`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS + `tsc`. **Step 5:** Commit `feat(billetera): servicio web de Apple y avisos`.

### Task 6: Google Wallet

**Files:**
- Create: `src/lib/server/googleWallet.ts`
- Test: `scripts/test-wallet.mjs`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `loyaltyObject(member, cfg)`, `giftObject(card, cfg)`, `loyaltyClass(cfg)`, `giftClass(cfg)`: objetos REST. Ids `${issuerId}.aura-sellos-${serial}`, `${issuerId}.aura-regalo-${serial}`, clases `${issuerId}.aura-sellos` y `${issuerId}.aura-regalo`.
  - `googleSaveUrl(kind, data): Promise<string>` → `https://pay.google.com/gp/v/save/<jwt>` (RS256, `aud: 'google'`, `typ: 'savetowallet'`, `origins: [SITE]`, `payload.loyaltyObjects` o `giftCardObjects` con el objeto completo y las clases).
  - `googleUpdate(kind, data, fetchImpl = fetch): Promise<'ok' | 'missing'>` (PATCH; 404 → `'missing'`)
  - `googleMessage(serial, promo, fetchImpl = fetch): Promise<'ok' | 'missing'>` (`addMessage`, `messageType: 'TEXT_AND_NOTIFY'`)
  - `googleExpire(serial, fetchImpl = fetch)` (`state: 'EXPIRED'`)
  - Token OAuth: JWT bearer a `https://oauth2.googleapis.com/token`, scope `https://www.googleapis.com/auth/wallet_object.issuer`, cacheado en memoria hasta 60 s antes de vencer.

- [ ] **Step 1: Pruebas que fallan** (con un par de claves RSA generado en la prueba y `fetch` falso): el JWT de guardado se verifica con la clave pública y trae el objeto con `loyaltyPoints.balance.int` = sellos; Gift Card trae `balance.micros` = saldo × 1.000.000 y `currencyCode: 'PYG'`; `googleUpdate` hace un solo pedido de token para dos llamadas seguidas; 404 → `'missing'`; 500 → lanza con mensaje sin la clave.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** Commit `feat(billetera): Google Wallet`.

### Task 7: Cola de avisos y operaciones del panel

**Files:**
- Create: `src/lib/server/walletOutbox.ts`
- Modify: `src/app/api/admin/[op]/route.ts` (pasar `adminId` a `wallet-promo`; después del commit, si la operación está en `WALLET_OPS`, llamar a `processOutbox`), `src/lib/server/adminOps.ts` (`'wallet-retry'` = no hace nada en la transacción; la ruta procesa la cola)
- Test: `scripts/test-supabase.mjs`

**Interfaces:**
- Consumes: Tasks 2, 5, 6.
- Produces:
  - `WALLET_OPS = new Set(['confirm-order','cancel-order','redeem-gift-card','loyalty-stamp','loyalty-redeem','loyalty-adjust','loyalty-delete','wallet-promo','wallet-retry'])`
  - `processOutbox(pool, deps = { apple: sendApplePush, google: googleUpdate, googleMessage }): Promise<{ done: number; failed: number }>`: toma hasta 200 filas sin `done_at` con `for update skip locked`, manda a Apple (tokens de `wallet_registrations`) y a Google (si está configurado), marca `done_at` o suma `attempts` y guarda `last_error` recortado a 300. Filas de promo (`kind = 'promo'`, `serial` = id de promo) usan `googleMessage` para cada miembro y un push Apple a cada registro de la tarjeta; actualizan `wallet_promos.recipients`.
  - `outboxPending(pool): Promise<number>`
- La respuesta de la ruta no cambia si `processOutbox` falla (se registra en consola y sigue).

- [ ] **Step 1: Pruebas que fallan:** con `deps` falsos, un canje encolado se marca hecho; si `apple` lanza, queda `attempts = 1` con `last_error` y `processOutbox` devuelve `failed: 1`; una promo cuenta `recipients` = registros Apple + respuestas `'ok'` de Google; `'missing'` no cuenta.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `npm run test:db` → PASS. **Step 5:** Commit `feat(billetera): cola de avisos`.

### Task 8: Páginas públicas y descarga de pases

**Files:**
- Create: `src/app/(store)/tarjeta/page.tsx`, `src/components/LoyaltySignup.tsx` (cliente), `src/app/api/wallet/alta/route.ts`, `src/app/(store)/billetera/[tipo]/[serial]/[firma]/page.tsx`, `src/components/WalletCard.tsx`, `src/app/api/wallet/pase/[tipo]/[serial]/[firma]/route.ts` (Apple: devuelve `.pkpass`; `?google=1`: redirige 302 a `googleSaveUrl`)
- Test: `scripts/test-wallet.mjs`

**Interfaces:**
- Consumes: Tasks 2–6.
- `POST /api/wallet/alta` JSON `{ name, phone, consent: true }` → 200 `{ url }` (enlace firmado) | 409 `{ error: 'Ese celular ya tiene tarjeta. Escribinos por WhatsApp y te la reenviamos.' }` | 400 validación | 429 `{ error: 'Demasiados intentos. Probá de nuevo en un rato.' }` | 404 si la billetera está apagada. Cuerpo máximo 2 KB. IP: `cf-connecting-ip`, si no `x-forwarded-for` (primer valor).
- La página `/billetera/tarjeta/...` muestra nombre de pila, sellos (dibujo de 6 círculos), premios y los botones disponibles; `/billetera/regalo/...` muestra para quién, monto, saldo, vencimiento, estado y botones. `robots: { index: false }` en ambas. Firma inválida o serial inexistente → `notFound()`.
- `/tarjeta` es indexable, con texto corto de qué es y el formulario. Botón de WhatsApp con `WHATSAPP_NUMBER` en el 409.

- [ ] **Step 1: Pruebas que fallan** (ruta de alta cargada con `loadTs` y base de prueba, como `test-gift-cards.mjs`): alta nueva → 200 con URL firmada; mismo celular escrito `+595 981 123 456` → 409 con el texto exacto y sin nombre; sin `consent` → 400; sexto intento de la misma IP en una hora → 429; sin `WALLET_SECRET` → 404. Ruta de pase: firma cambiada → 404; serial inexistente con firma válida → 404 con el mismo cuerpo.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS + `tsc`. **Step 5:** Commit `feat(billetera): alta y páginas de la billetera`.

### Task 9: Panel

**Files:**
- Create: `src/admin/AdminWallet.tsx`, `src/lib/walletService.ts` (cliente: `subscribeMembers`, `subscribeMemberEvents`, y wrappers de `adminCall` para cada operación)
- Modify: `src/admin/AdminDashboard.tsx` (pestaña `wallet`, hash `billetera`, etiqueta «Billetera»), `src/admin/AdminGiftCards.tsx` (botón «Copiar enlace para la billetera» y el enlace dentro del texto de `giftCardWhatsAppUrl`), `src/lib/giftCardVoucher.ts` (`giftCardWhatsAppUrl(card, walletUrl?)`), `src/app/api/admin/[op]/route.ts` (operación de lectura `'wallet-links'`: dado `{ kind, serial }` devuelve el enlace firmado; el firmado no puede hacerse en el navegador porque `WALLET_SECRET` es del servidor), `'wallet-summary'` → `{ members, rewardsPending, appleDevices, outboxPending, lastPromoAt }`.

**Interfaces:**
- Consumes: Tasks 2, 3, 7.
- Lectura de miembros: las tablas no tienen políticas RLS, así que el panel las lee por operaciones del servidor (`'wallet-members'` con `{ query }`, devuelve hasta 50; `'wallet-member'` con `{ id }` devuelve miembro + últimos 50 eventos), no por `watch` de Supabase.
- Pantalla según el spec: resumen, buscador, ficha con Sumar sello (campo «Número de venta de Caja»), Canjear premio, Ajustar ±1 con motivo, Copiar enlace, Abrir WhatsApp, Borrar (escribir el celular), Mandar novedad (contadores 40/140 y aviso legal; deshabilitado con la fecha de la próxima si ya hubo una en 7 días), Avisos pendientes con Reintentar. Estados vacíos y de error con el estilo de `AdminGiftCards.tsx`. Si `walletEnabled().any` es falso: un aviso «La billetera está apagada: falta configurar WALLET_SECRET (ver docs/BILLETERA.md)».

- [ ] **Step 1:** Prueba en `scripts/test-supabase.mjs`: `wallet-members` con `query` `'0981'` devuelve solo coincidencias y nunca más de 50.
- [ ] **Step 2:** FAIL. **Step 3:** implementar panel y operaciones. **Step 4:** `npm run test:db` y `npx tsc --noEmit` → PASS.
- [ ] **Step 5:** Revisar en el navegador con `npm run dev` (datos de prueba en una base local): panel en escritorio y en 375 px, sin desbordes, estados vacío/cargando/error.
- [ ] **Step 6:** Commit `feat(billetera): sección Billetera en el panel`.

### Task 10: Documentación y cierre

**Files:**
- Create: `docs/BILLETERA.md`
- Modify: `CLAUDE.md` del proyecto (una sección corta: qué hay, variables, dónde está la guía)

- [ ] **Step 1:** `docs/BILLETERA.md`: cómo sacar cada variable (Apple: Pass Type ID, certificado `.p12` → PEM con `openssl`, WWDR G4; Google: cuenta de emisor, cuenta de servicio, permisos de la consola de Wallet), cómo cargarlas en Coolify en base64 (runtime, no build), cómo probar el primer pase y qué hacer si los avisos quedan pendientes. Sin valores reales.
- [ ] **Step 2:** Correr todo: `npm run test:loyalty`, `npm run test:wallet`, `npm run test:db`, `npx tsc --noEmit`, `npm run build`. Todo verde, salvo las 3 fallas previas de `test:gift-cards` (pruebas que no mandan `x-aura-data-version`; ya fallaban antes de este trabajo, se informan, no se arreglan acá).
- [ ] **Step 3:** Revisar `/tarjeta` y `/billetera/...` en celular (375 px) y escritorio; confirmar que el pie de página de la tienda no cambió.
- [ ] **Step 4:** Revisión de seguridad de la rama (estándar Croman: OWASP, dependencias con `npm audit --omit=dev`, datos expuestos). Decir qué se probó y qué no (Apple y Google reales no, hasta tener las claves).
- [ ] **Step 5:** Commit `docs(billetera): guía de configuración`. **No empujar a `main`**: empujar despliega producción; lo decide Croman.
