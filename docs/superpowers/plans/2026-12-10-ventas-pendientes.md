# Ventas que se pagan otro día — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En la Caja de Aura, una venta puede quedar «Pendiente de pago», se ve en un bloque «Por cobrar» de cualquier mes y se marca pagada con la fecha real del cobro, que es cuando cuenta en el flujo de caja.

**Architecture:** Dos columnas nuevas en `public.sales` (`paid_at`, `paid_amount`). Funciones puras en `src/lib/sales.ts` (`markPaid`, `reopenSale`) y en `src/lib/erp.ts` (el flujo reparte lo cobrado entre el mes de la venta y el mes del pago). El panel suma dos lecturas: pendientes de todos los meses y pagos recibidos en el mes.

**Tech Stack:** Next.js 16 / React 19, Supabase self-hosted (Postgres 17, PostgREST, RLS), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-10-ventas-pendientes-design.md`

## Global Constraints

- Las ventas sin fecha de pago (`paid_at` null, `paid_amount` 0) se calculan exactamente igual que hoy.
- Las cuentas «Solo Caja» no ganan permisos: todo pasa por `save-sale`, que ya tienen.
- Montos en guaraníes enteros. Fechas `YYYY-MM-DD` (hora de Paraguay con `paraguayDate()`).
- Textos de pantalla en español de Paraguay (voseo), como el resto del panel.
- Migración con `psql -U supabase_admin` (con `postgres` falla: «must be owner of table sales»).

## Review Focus

- Pago con fecha anterior a la venta: se rechaza con mensaje claro (test en Task 1 y Task 2).
- Venta pendiente de noviembre mirando diciembre: aparece en «Por cobrar» (lectura sin filtro de fecha, Task 3).
- Venta vendida y pagada el mismo mes: la plata cuenta una sola vez (test en Task 2).
- Volver a pendiente una venta pagada después: recupera la seña y borra la fecha de pago (test en Task 2).
- Venta pendiente anulada: sale de «Por cobrar» y no suma caja (test en Task 2; filtro `status = 'pendiente'` en Task 3).

---

### Task 1: Base de datos y servidor

**Files:**
- Create: `supabase/migrations/006_ventas_pendientes.sql`
- Modify: `src/lib/server/adminOps.ts` (`saleToRow`)
- Modify: `src/lib/sales.ts` (`Sale` gana `paidAt?: string | null; paidAmount?: number`)
- Test: `scripts/test-supabase.mjs` (cargar 006 en `before`, casos nuevos)

**Interfaces:**
- Produces: columnas `paid_at date null`, `paid_amount bigint not null default 0`; `saleToRow` escribe `paid_at: sale.paidAt ?? null, paid_amount: sale.paidAmount ?? 0`. `saleFromRow` ya camelcasea a `paidAt`/`paidAmount`.

- [ ] **Step 1: Tests que fallan** en `scripts/test-supabase.mjs`, sección caja:
  - `caja: una venta pagada otro día guarda la fecha y el monto del pago`: `run('saveSale', {sale: {...venta, id:'p1', status:'pagada', collected:70000, paidAt:'2026-11-02', paidAmount:50000}})`; leer fila → `paid_at = '2026-11-02'`, `paid_amount = 50000`.
  - `caja: la base rechaza pagos incoherentes`: insert directo como `db` con `paid_at` y `paid_amount = 0` → rechaza; `paid_amount > collected` → rechaza; `status = 'pendiente'` con `paid_at` → rechaza; `paid_at < date` → rechaza (todas `/sales_paid_check/`).
  - En el test existente de cuenta de Caja: `caja((c) => c.query('select paid_at, paid_amount from public.sales'))` devuelve filas.
- [ ] **Step 2:** `npm run test:db` → fallan (columna no existe).
- [ ] **Step 3: Migración** `006_ventas_pendientes.sql`:

```sql
alter table public.sales
  add column paid_at date,
  add column paid_amount bigint not null default 0;
alter table public.sales add constraint sales_paid_check check (
  (paid_at is null) = (paid_amount = 0)
  and paid_amount between 0 and collected
  and (paid_at is null or (status <> 'pendiente' and paid_at >= date))
);
create index sales_paid_at_idx on public.sales (paid_at) where paid_at is not null;
create index sales_pending_idx on public.sales (date) where status = 'pendiente';
```

  Cargarla en `before` después de 005. Agregar los campos a `Sale` y a `saleToRow`.
- [ ] **Step 4:** `npm run test:db` → todo pasa.
- [ ] **Step 5: Commit** `Add paid date and amount to Caja sales`.

### Task 2: Reglas y cálculo de caja

**Files:**
- Modify: `src/lib/sales.ts` (`validateSale`, `markPaid`, `reopenSale`)
- Modify: `src/lib/erp.ts` (`cashFlowOf`, `erpSummary`)
- Test: `scripts/test-erp.mjs`

**Interfaces:**
- Consumes: `Sale.paidAt`, `Sale.paidAmount` (Task 1).
- Produces:
  - `markPaid(sale: Sale, paidAt: string, paymentMethod: string): Sale` → `status 'pagada'`, `collected = total`, `paidAmount = total - sale.collected`, `paidAt` (si `paidAmount` da 0, `paidAt = null`), `paymentMethod`.
  - `reopenSale(sale: Sale): Sale` → `status 'pendiente'`, `collected = collected - (paidAmount ?? 0)`, `paidAt null`, `paidAmount 0`.
  - `cashFlowOf(sales, expenses, payments: Pick<Sale,'status'|'paidAmount'>[] = [])`: ventas del período aportan `collected - (paidAmount ?? 0) - deliveryActual - otherCosts`; cada pago del período aporta `paidAmount`; anuladas no aportan.
  - `erpSummary(sales, expenses, payments = [])`: `collected` = lo cobrado en el mes con la misma regla; `cashFlow` usa ese `collected`; el resto no cambia.

- [ ] **Step 1: Tests que fallan** en `scripts/test-erp.mjs`:
  - `markPaid registra el saldo como pago del día`: venta pendiente total 102000 con `collected 20000` → `markPaid(s,'2026-11-05','Efectivo')` da `collected 102000`, `paidAmount 82000`, `paidAt '2026-11-05'`, `status 'pagada'`, `paymentMethod 'Efectivo'`.
  - `reopenSale devuelve la seña`: `reopenSale(markPaid(...))` da `collected 20000`, `paidAmount 0`, `paidAt null`, `status 'pendiente'`.
  - `validateSale`: pendiente sin cliente → `'Para dejarla pendiente, cargá el nombre de la clienta.'`; pendiente con `paidAt` → error; pagada con `paidAt < date` → `'La fecha del pago no puede ser anterior a la venta.'`; `paidAmount > collected` → error; venta de siempre (sin campos nuevos) → `null`.
  - `cashFlowOf reparte el cobro`: venta de octubre `collected 102000, paidAmount 82000, deliveryActual 10900, otherCosts 500` → flujo de octubre (sin pagos) `102000-82000-10900-500`; flujo de noviembre con `[]` ventas y esa venta como pago → `82000`.
  - `vendida y pagada el mismo mes cuenta una vez`: misma venta en `sales` y en `payments` → `102000-10900-500`.
  - `anulada no suma` en ventas ni en pagos.
  - `erpSummary(sales, expenses, payments).collected` coincide con la regla.
- [ ] **Step 2:** `npm run test:erp` → fallan.
- [ ] **Step 3:** Implementar en `sales.ts` y `erp.ts`. `validateSale` valida `paidAt` con el mismo formato de fecha que `date`, y que `paidAmount` sea entero entre 0 y `collected`.
- [ ] **Step 4:** `npm run test:erp` y `npm run test:db` → pasan (las ventas viejas no cambian).
- [ ] **Step 5: Commit** `Count later payments in the month they arrive`.

### Task 3: Panel: «Por cobrar» y «Marcar pagada»

**Files:**
- Modify: `src/lib/salesService.ts` (`subscribePendingSales`, `subscribeSalePayments`, `subscribeCashFlow`)
- Create: `src/admin/PendingSales.tsx`
- Modify: `src/admin/AdminSales.tsx` (cargar pendientes y pagos; pasarlos a `ErpPanel`; `erpSummary(sales, expenses, payments)`; texto del flujo; «Pagó el …» en filas)
- Modify: `src/admin/ErpForms.tsx` (`SaleForm`)

**Interfaces:**
- Consumes: `markPaid`, `reopenSale` (Task 2), `saveSale(sale)` de `salesService`.
- Produces:
  - `subscribePendingSales(cb: (sales: Sale[]) => void, onError)`: `status = 'pendiente'`, todas las fechas, orden por `date` ascendente.
  - `subscribeSalePayments(from, to, cb: (sales: Sale[]) => void, onError)`: `paid_at` entre `from` y `to`, `status <> 'anulada'`.
  - `subscribeCashFlow`: tercera lectura `id,status,paid_amount` con `paid_at` en el rango; la pasa a `cashFlowOf`.
  - `PendingSales({ sales, onEdit(sale), onMarkPaid(sale, paidAt, method): Promise<void> })`.

- [ ] **Step 1:** Servicios nuevos en `salesService.ts` con `watch(['sales'], …)` como `subscribeSales`.
- [ ] **Step 2:** `PendingSales.tsx`: título «Por cobrar» con el total de saldos. Por venta: clienta, teléfono, fecha, total, cobrado, saldo, «hace N días» y un botón «Marcar pagada» que abre en la misma fila fecha (default `paraguayDate()`) + medio (`PAYMENT_METHODS`, default el de la venta) + «Confirmar». La fila abre la venta. Vacío: no se muestra. Mismo estilo que las tablas de `AdminSales` (sin cursivas ni degradés: skill `estilo-frontend-croman`). Usable en celular.
- [ ] **Step 3:** `AdminSales`: suscribirse a pendientes (una vez) y a pagos del mes; mostrar `PendingSales` arriba de la vista Ventas y una línea «Por cobrar: N ventas · Gs. X» en el Resumen; `onMarkPaid` = `saveSale(markPaid(...))` con aviso «Venta marcada como pagada.». Las filas con `paidAt` muestran «Pagó el dd/mm». Texto del flujo: agregar «Lo que se paga otro día cuenta en el mes del pago.».
- [ ] **Step 4:** `SaleForm`: opción «Pendiente de pago»; si la venta estaba pendiente y se elige «Pagada», mostrar «Fecha del pago» (default hoy) y guardar con `markPaid(sale, fecha, sale.paymentMethod)`; si una venta con `paidAt` vuelve a «Pendiente de pago», aplicar `reopenSale`.
- [ ] **Step 5:** `npm run lint` → sin errores.
- [ ] **Step 6: Commit** `Add the Por cobrar list and Marcar pagada to the Caja`.

### Task 4: Verificar, migrar y publicar

- [ ] **Step 1:** `npm run test:erp`, `npm run test:roles`, `npm run test:db`, `npm run lint`, `npm run build` → todo verde.
- [ ] **Step 2:** Probar el panel en local contra datos de prueba (venta pendiente de otro mes, marcar pagada, volver a pendiente), en celular y escritorio.
- [ ] **Step 3:** Aplicar 006 en producción en una sola transacción y verificar las columnas y el check.
- [ ] **Step 4:** `gitleaks`, push a `main` (Coolify despliega) y comprobar que la Caja carga en vivo sin errores.
