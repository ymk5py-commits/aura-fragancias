# Ventas que se pagan otro día (Caja de Aura)

Diseño corto, 10 dic 2026.

## Para qué

Hay clientas que se llevan el perfume en el momento y pagan otro día. Croman quiere cargar esa venta en la Caja,
que quede **pendiente** hasta que paguen y, cuando pagan, marcarla como pagada. Pidió que sea solo eso.

## Cómo está hoy

- La venta ya tiene el estado «Pendiente / cobro parcial» y un campo «Cobrado hasta ahora». Nunca se usó: las 114
  ventas cargadas están pagadas.
- La Caja muestra un mes por vez. Una venta pendiente de noviembre no aparece al mirar diciembre.
- Lo cobrado cuenta en el flujo de caja del mes de la venta, aunque la plata entre otro mes.

## Qué se hace

1. **Cargar pendiente.** En la venta, el estado se llama «Pendiente de pago». Si la clienta deja una seña, va en
   «Cobrado hasta ahora», como hoy. Para dejarla pendiente hace falta el nombre de la clienta.
2. **Bloque «Por cobrar».** Arriba del registro de ventas, todas las ventas pendientes de cualquier mes: clienta,
   teléfono, fecha de la venta, total, cobrado, saldo y días desde la venta. Se ve aunque se esté mirando otro mes.
3. **Marcar pagada.** Un botón en cada venta pendiente. Pide la fecha del pago (hoy por defecto) y el medio. La
   venta pasa a «Pagada», lo cobrado pasa a ser el total y se guardan la fecha y el monto de ese pago.
4. **La plata cuenta cuando entra.** La seña cuenta en el mes de la venta. Lo que se paga al marcarla pagada cuenta en
   el mes de la fecha de pago. Eso vale para el flujo del mes y para el saldo que pasa de un mes al siguiente.
   Las ventas, el costo y el margen siguen contando en el mes de la venta.
5. **Cuentas «Solo Caja».** Pueden cargar ventas pendientes y marcarlas pagadas: es la operación `save-sale`, que ya
   tienen permitida.

## Qué no se hace

- Cuotas con historial de cada pago. Si alguna vez hace falta, se pasa a una tabla de pagos aparte.
- Recordatorios automáticos, intereses o límites de crédito.

## Lo que no puede pasar

- Que cambien los números de meses ya cargados. Las ventas sin fecha de pago se calculan igual que hoy.
- Que una cuenta «Solo Caja» pueda hacer algo más que hoy.

## Formas de construirlo

| Forma | Qué implica | Decisión |
|---|---|---|
| Fecha y monto del pago en la misma venta | Dos columnas nuevas en `sales`. Poco cambio. Alcanza para un pago posterior. | **Elegida**: Croman dijo que pagan otro día y que es solo eso. |
| Cada pago en una tabla aparte | Historial de cuotas y caja exacta con varios pagos. Más trabajo. | Para más adelante, si aparecen cuotas. |
| Pagos guardados dentro de la venta (lista) | Hay que leer todas las ventas con deuda para calcular cada mes. | Descartada. |

## Decisiones técnicas (del constructor)

- Migración `006_ventas_pendientes.sql`: `sales.paid_at date null` y `sales.paid_amount bigint not null default 0`, con
  `check (paid_at is null) = (paid_amount = 0)` y `paid_amount <= collected`. Se aplica con `psql -U supabase_admin`.
- El flujo de un mes suma `collected - paid_amount` de las ventas con fecha en el mes, más `paid_amount` de las ventas
  con `paid_at` en el mes. `cashFlowOf`, `erpSummary` y `subscribeCashFlow` se ajustan juntos.
- Volver a poner pendiente una venta pagada borra `paid_at` y `paid_amount`.
- Pruebas: casos nuevos en `test:db` (columnas, checks, lectura de la Caja) y pruebas puras del cálculo del flujo.
