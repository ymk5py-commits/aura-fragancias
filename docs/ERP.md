# Caja Äura

Acceso: `/admin#ventas`, pestaña **Caja / ERP**. Etiquetas mantiene su pestaña `/admin#etiquetas`.

## Uso

- Registrar una venta: seleccionar código del catálogo, presentación y cantidad. El precio es editable; el costo unitario es automático y está protegido. Las ventas nuevas usan el parámetro vigente en Costos y las guardadas conservan su costo histórico. Cambiar a otra presentación usa su costo actual; volver a la presentación original recupera el costo histórico. El costo total multiplica el costo unitario por la cantidad. Agregar las demás fragancias, descuento, delivery cobrado/real y comisión. Pagada registra el total cobrado; Pendiente permite un cobro parcial. Anulada conserva el movimiento y lo excluye del resultado.
- Registrar un gasto: Operativo (publicidad, celular/internet, impuestos), Mercadería (insumos/envases), Inversión (equipamiento) o Retiro (socios). Elegir fecha, monto, categoría, detalle y estado.
- Costos: receta y packaging por 10, 30 y 50 ml, según la pestaña COSTOS de AURA CAJA. Guardar afecta las próximas ventas. Las ventas existentes conservan el costo de cada unidad.
- Resumen: elegir el mes. Ganancia = venta de productos menos costos vendidos, más diferencia de delivery, menos comisiones y gastos operativos. Compras, inversiones y retiros se presentan aparte. Flujo = cobros menos delivery real, comisiones y gastos pagados; no incluye saldo inicial.
- Stock: mililitros de perfume preparado por código y su valor al costo del líquido de Costos (sin frasco, caja ni bolsa). **Cargar conteo** fija lo que hay, con hasta dos decimales (310,7 o 310.7; 1.000 es mil), y muestra bajo cada código lo que va a guardar; **Cargar o corregir** suma una entrada, resta una salida y muestra lo ya cargado de ese código. Cada venta posterior al conteo descuenta su presentación por la cantidad; editarla o anularla corrige el stock. Un cambio en una venta anterior al conteo no mueve el stock: se corrige con **Cargar o corregir**. Cada código se cuenta desde que se anotó, así lo vendido mientras se hace el conteo también descuenta. El tester no descuenta porque no tiene mililitros definidos. Las cuentas de Caja ven los mililitros, sin valor ni carga.
- Para reponer: cuadro rojo en Resumen y marca en Stock cuando de un perfume a la venta quedan menos de 50 ml, o menos de lo que se vende en 21 días (lo que macera un lote nuevo) al ritmo de los últimos 30. Los límites están en `src/lib/stock.ts`.
- Borrar (solo administradoras): ventas y gastos, desde la lista o el formulario, y movimientos de stock, que también se corrigen. Antes de confirmar se muestra qué cambia. La venta de un pedido web se borra recién cuando el pedido está cancelado. Anular la deja en el registro; borrar la saca. El servidor guarda en `erp_history` una copia de lo borrado o corregido, con la cuenta y la hora; el panel no la muestra. Un conteo mal cargado conviene corregirlo: al borrarlo vuelve a valer el conteo anterior.
- Venta sin stock: el servidor no guarda una venta que deje un código por debajo de cero, ni la de un código que nunca se cargó. El formulario avisa antes, con lo que hay y lo que queda. No se controlan los testers, las ventas con fecha anterior al conteo (el conteo ya las incluye, aunque se carguen o se amplíen después) ni el historial importado. Reactivar una venta anulada pide stock como si se cargara de nuevo. En una venta ya guardada se puede corregir el cliente o el cobro, o bajar la cantidad, aunque el código esté en negativo. El control corre dentro de la transacción y con un bloqueo, así dos cajas no venden el mismo último frasco.
- Valor de venta (solo administradoras): lo que se cobraría si todo el stock se envasa en una sola presentación, al precio actual y con frascos enteros de cada código; también se ve por código. Son alternativas: no se suman entre sí.
- Exportar: CSV de todos los movimientos que coinciden con el filtro del mes, aunque la tabla muestre una sola página. En ventas con varias fragancias los importes compartidos figuran una sola vez.

## Pedidos web

Confirmar desde Pedidos guarda el pedido y su venta en una única transacción, con un ID estable. Repetir no duplica el movimiento. Cancelar anula también la venta; reabrir y confirmar reutiliza el registro con sus costos originales. Revisar delivery real y comisiones después de confirmar. Los pedidos ya confirmados tienen un botón para registrarlos en caja sin reenviar conversiones a Meta. La herramienta manual de Meta sigue disponible en Resumen; no crea ventas de caja.

Un pedido pendiente no reserva stock. Al confirmarlo, si no alcanza, queda pendiente y se muestra qué código falta; volver a confirmar uno cancelado controla el stock otra vez, descuenta desde ese momento y deja la venta con la fecha de ese día.

La tienda marca **Sin stock** cada presentación que no alcanza, sin mostrar mililitros. La consulta del checkout tampoco los devuelve, pero quien pregunte muchas cantidades puede estimarlos. Se actualiza al guardar una venta, un pedido o un movimiento de stock, y como máximo cada dos minutos. Antes de mostrar los datos para transferir, el checkout consulta `/api/stock`. Si el stock no se puede leer, la tienda sigue vendiendo y el control queda en la confirmación.

## Planilla e historial

La estructura se basa en AURA CAJA: Fecha, COD, Fragancia, Cliente, ML, Cantidad, PV, Total cobrado, Delivery cobrado/real, Costo UN, Total costo y Ganancia. El ERP agrupa varias fragancias en una venta y separa cobros, gastos y resultados.

**Historial** carga una copia privada de las 20 pestañas de ventas y gastos de AURA CAJA, leída el 4 de octubre de 2026, incluyendo meses ocultos. La copia se prepara en `erpImports/aura-caja`; todavía no crea movimientos. También admite cargar o descargar una copia revisada. Los datos de clientes e importes no se incluyen en el repositorio ni en archivos públicos.

Elegir todo el historial o un mes, revisar observaciones y corregir filas con **Revisar → Aplicar a la copia**. Las correcciones de CEL/INTERNET a Gs. 214.914 y de fechas ausentes o copiadas de otro mes requieren activar sus opciones explícitas; no se aplican por defecto. La fecha mensual asignada es el primer día del mes y conserva una nota de que el día real no está confirmado. Guardar la copia revisada antes de salir si se quiere conservar el trabajo de revisión sin importar.

Se conserva una venta por fila, sin agrupar clientes ni deducir tickets. Cantidad, precio, costo histórico y delivery se toman de la fila. Diferencias entre cantidad × precio y Total Cobrado se presentan como descuentos para revisar; totales superiores al precio bloquean la fila. Códigos cortos reconocibles se completan con ceros y se señalan; códigos fuera del catálogo y fragancias combinadas se mantienen como históricos. Canal y pago no informados se registran como Otro. Costos desconocidos no se convierten en cero. Totales y fórmulas de filas vacías se omiten.

**Importar registros revisados** incorpora solamente filas válidas y deja las incompletas pendientes. Una ID por planilla/pestaña/fila/bloque impide duplicados: repetir la importación conserva los registros existentes, incluso editados o anulados. Lo que se borró en Caja no vuelve. Se procesa en transacciones de 20 movimientos; un error permite reanudar sin duplicar los bloques ya guardados. No modifica la planilla original ni envía conversiones a Meta.

El resultado puede diferir del RESUMEN de Sheets cuando sus fórmulas difieren de los importes efectivos. Antes de la migración definitiva queda pendiente confirmar el alcance y los gastos dudosos. Este módulo no registra cuotas en meses distintos como movimientos separados.

## Persistencia y verificación

Firestore: `sales`, `expenses`, `salesConfig/costs`, `erpImports/aura-caja`. Datos de caja privados para las cuentas autenticadas que acceden al administrador. Todas esas cuentas pueden gestionar ventas, gastos, costos e historial con los mismos permisos del panel. Los movimientos no se borran: se anulan. Ediciones con versiones anteriores se rechazan para evitar sobrescrituras entre ventanas. Las reglas de las colecciones existentes se conservan.

Verificación: `npm run test:import` (incluye los cálculos ERP), pruebas con emulador en `scripts/test-rules.mjs`, `npm run lint`, `npm run build` y prueba de formularios en navegador con movimientos locales temporales. No se cargan ventas ficticias en producción.
