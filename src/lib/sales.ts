import type { Order } from '../types';

/** Presentaciones que vende la tienda: siempre existen en Caja y no se pueden quitar. */
export const SALE_SIZES = ['10 ML', '30 ML', '50 ML'] as const;
/** Tester: presentación fija de Caja (no se vende en la tienda). Su costo es el packaging cargado en Costos, sin cálculo por mililitro. */
export const TESTER_SIZE = 'TESTER';
/** Presentaciones de Caja que no se pueden quitar. */
export const FIXED_SIZES: readonly string[] = [TESTER_SIZE, ...SALE_SIZES];
/** Texto «<ml> ML» o TESTER. Las presentaciones extra (100 ML, etc.) se crean en Costos y viven en la receta de costos. */
export type SaleSize = string;
export const MAX_SALE_SIZES = 12;
const SIZE_PATTERN = /^[1-9]\d{0,3} ML$/;
export const isSaleSize = (value: unknown): value is SaleSize => typeof value === 'string' && (value === TESTER_SIZE || SIZE_PATTERN.test(value));
/** Mililitros de la presentación; el tester cuenta como 0 (va primero en las listas y no lleva líquido calculado). */
export const sizeMl = (size: SaleSize) => size === TESTER_SIZE ? 0 : parseInt(size, 10);
export const sortSizes = (sizes: Iterable<SaleSize>): SaleSize[] => [...new Set(sizes)].sort((a, b) => sizeMl(a) - sizeMl(b));
export type SaleStatus = 'pagada' | 'pendiente' | 'anulada';
export type SaleChannel = 'Mostrador' | 'WhatsApp' | 'Instagram' | 'Web' | 'Mayorista' | 'Otro';
export const SALE_CHANNELS: SaleChannel[] = ['Mostrador', 'WhatsApp', 'Instagram', 'Web', 'Mayorista', 'Otro'];
export const PAYMENT_METHODS = ['Efectivo', 'Transferencia', 'QR', 'Tarjeta', 'Otro'];
// Valores actuales leídos en COSTOS de AURA CAJA (no los costos históricos).
export const INITIAL_COSTS: Record<SaleSize, number> = { [TESTER_SIZE]: 2500, '10 ML': 7566, '30 ML': 14898, '50 ML': 20987 };
/** La bolsa va aparte del frasco: una venta lleva una, salvo que se indique otra cantidad. */
export const DEFAULT_BAGS = 1;
export const MAX_BAGS = 1000;

export interface SaleItem {
  lineId?: string;
  code: string;
  name: string;
  size: SaleSize;
  quantity: number;
  unitPrice: number;
  unitCost: number | null;
}

/** Identidad estable de cada renglón, incluso al quitar otra fragancia de la venta. */
export function saleLineId(item: SaleItem, index: number) { return item.lineId || `legacy_${index}`; }

export function changeSaleSize(item: SaleItem, size: SaleSize, costs: Record<SaleSize, number>, prices: Record<SaleSize, number>, original?: SaleItem): SaleItem {
  if (size === item.size) return item;
  if (original?.size === size) return { ...item, size, unitPrice: original.unitPrice, unitCost: original.unitCost };
  return { ...item, size, unitPrice: prices[size] ?? 0, unitCost: costs[size] ?? null };
}

/**
 * Bolsas de una venta y su costo unitario: el de hoy si es nueva, el del día en que se cargó si ya existía.
 * Una venta de antes de separar las bolsas las tiene dentro del costo de cada frasco, así que sigue sin dato.
 */
function enforceBags(sale: Sale, previous: Sale | null, bagCost: number): Pick<Sale, 'bags' | 'bagCost'> {
  if (previous && previous.bags == null) return { bags: null, bagCost: null };
  const expected = previous ? previous.bagCost : bagCost;
  if (sale.bagCost != null && sale.bagCost !== expected) throw new Error(previous
    ? 'El costo histórico de las bolsas está protegido. Volvé a abrir la venta; para cambiar costos futuros usá Costos.'
    : 'El costo parametrizado cambió. Volvé a abrir la venta para revisar el costo y el margen actualizados.');
  return { bags: sale.bags ?? previous?.bags ?? DEFAULT_BAGS, bagCost: expected };
}

/** Comprueba el costo en el guardado, además del bloqueo visible del formulario. */
export function enforceSaleCosts(sale: Sale, previous: Sale | null, costs: Record<SaleSize, number>, bagCost: number): Sale {
  const originals = new Map(previous?.items.map((item, i) => [saleLineId(item, i), item]) || []);
  const used = new Set<string>();
  const items = sale.items.map((item, i) => {
    const lineId = saleLineId(item, i);
    if (used.has(lineId) || lineId.length > 100) throw new Error('Revisá las fragancias repetidas del formulario.');
    used.add(lineId);
    const original = originals.get(lineId);
    const expected = original && original.size === item.size ? original.unitCost : costs[item.size];
    if (expected === undefined) throw new Error(`La presentación ${item.size} ya no está disponible. Elegí otra.`);
    if (item.unitCost !== expected) throw new Error(original && original.size === item.size
      ? 'El costo histórico de esta fragancia está protegido. Volvé a abrir la venta; para cambiar costos futuros usá Costos.'
      : 'El costo parametrizado cambió. Volvé a abrir la venta para revisar el costo y el margen actualizados.');
    return { ...item, lineId, unitCost: expected };
  });
  return { ...sale, items, ...enforceBags(sale, previous, bagCost) };
}

export interface Sale {
  id: string;
  date: string;
  customer: string;
  phone: string;
  channel: SaleChannel;
  paymentMethod: string;
  status: SaleStatus;
  items: SaleItem[];
  discount: number;
  deliveryCharged: number;
  deliveryActual: number;
  otherCosts: number;
  /** Bolsas que lleva. Sin dato en las ventas de antes de separarlas: ahí la bolsa está en el costo de cada frasco. */
  bags?: number | null;
  /** Costo de cada bolsa el día de la venta. Va siempre junto con `bags`. */
  bagCost?: number | null;
  collected: number;
  /** Día en que se pagó una venta que había quedado pendiente. Lo que entró ese día cuenta en ese mes. */
  paidAt?: string | null;
  /** Lo que se cobró en paidAt (el resto de collected es la seña, del día de la venta). */
  paidAmount?: number;
  notes: string;
  sourceOrderId?: string;
  sourceOrderCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function paraguayDate(timestamp = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(timestamp);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function saleTotals(sale: Pick<Sale, 'items' | 'discount' | 'deliveryCharged' | 'deliveryActual' | 'otherCosts' | 'collected' | 'bags' | 'bagCost'>) {
  const subtotal = sale.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const revenue = subtotal - sale.discount;
  const bagsCost = (sale.bags ?? 0) * (sale.bagCost ?? 0);
  const productCost = sale.items.reduce((sum, item) => sum + item.quantity * (item.unitCost ?? 0), 0) + bagsCost;
  const costsComplete = sale.items.every((item) => item.unitCost != null);
  const deliveryDifference = sale.deliveryCharged - sale.deliveryActual;
  const total = revenue + sale.deliveryCharged;
  return {
    subtotal, revenue, total, productCost, bagsCost, costsComplete, deliveryDifference,
    units: sale.items.reduce((sum, item) => sum + item.quantity, 0),
    totalCost: productCost + sale.deliveryActual + sale.otherCosts,
    profit: costsComplete ? revenue - productCost + deliveryDifference - sale.otherCosts : null,
    balance: Math.max(0, total - sale.collected),
  };
}

/** Fecha real AAAA-MM-DD (rechaza 2026-02-30). */
function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}

/** Cobra el saldo de una venta pendiente el día `paidAt`: ese monto cuenta en la caja de ese mes. */
export function markPaid(sale: Sale, paidAt: string, paymentMethod: string): Sale {
  const total = saleTotals(sale).total;
  const paidAmount = Math.max(0, total - sale.collected);
  return { ...sale, status: 'pagada', collected: total, paymentMethod, paidAt: paidAmount ? paidAt : null, paidAmount };
}

/** Vuelve a dejar pendiente una venta pagada otro día: queda solo la seña y se borra el pago. */
export function reopenSale(sale: Sale): Sale {
  return { ...sale, status: 'pendiente', collected: sale.collected - (sale.paidAmount ?? 0), paidAt: null, paidAmount: 0 };
}

/** Días enteros entre la fecha de una venta y hoy (ambas AAAA-MM-DD). */
export function daysSince(date: string, today: string): number {
  return Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86400000);
}

/**
 * Lo que guarda el formulario de venta. Una venta pagada que estaba pendiente (o que ya se había pagado otro día)
 * conserva la seña en el día de la venta y registra el resto como pago del día `paidDate`.
 */
export function saleToSave(sale: Sale, initial: Sale, paidDate: string): Sale {
  if (sale.status !== 'pagada') return sale;
  if (initial.status === 'pendiente' || initial.paidAt) {
    return markPaid({ ...sale, collected: sale.collected - (sale.paidAmount ?? 0), paidAmount: 0 }, paidDate, sale.paymentMethod);
  }
  return { ...sale, collected: saleTotals(sale).total };
}

export function validateSale(sale: Sale): string | null {
  if (!sale.id || sale.id.includes('/')) return 'La venta necesita un identificador válido.';
  if (!isDay(sale.date)) return 'Revisá la fecha de la venta.';
  if (!['pagada', 'pendiente', 'anulada'].includes(sale.status) || !SALE_CHANNELS.includes(sale.channel)) return 'Revisá el estado y el canal de la venta.';
  if (sale.customer.length > 120 || sale.phone.length > 40 || sale.notes.length > 2000) return 'El cliente, teléfono o las notas son demasiado largos.';
  if (!PAYMENT_METHODS.includes(sale.paymentMethod)) return 'Elegí una forma de pago.';
  if (!sale.items.length || sale.items.length > 50) return 'Agregá entre 1 y 50 fragancias.';
  const money = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
  for (const item of sale.items) {
    if (item.lineId !== undefined && (typeof item.lineId !== 'string' || !item.lineId.trim() || item.lineId.length > 100)) return 'Revisá el identificador de la fragancia.';
    if (!item.code.trim() || !item.name.trim() || item.code.length > 60 || item.name.length > 200) return 'Cada fragancia necesita código y nombre.';
    if (!isSaleSize(item.size)) return 'Elegí una presentación válida.';
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 10000) return 'La cantidad debe ser un entero entre 1 y 10.000.';
    if (!money(item.unitPrice) || (item.unitCost !== null && !money(item.unitCost))) return 'Los precios y costos deben ser guaraníes enteros, sin valores negativos.';
  }
  if (![sale.discount, sale.deliveryCharged, sale.deliveryActual, sale.otherCosts, sale.collected].every(money)) return 'Revisá los importes: usá guaraníes enteros, sin valores negativos.';
  const withBags = sale.bags != null;
  if (withBags !== (sale.bagCost != null) || (withBags && (!Number.isSafeInteger(sale.bags) || sale.bags! < 0 || sale.bags! > MAX_BAGS || !money(sale.bagCost!)))) return `Revisá las bolsas de la venta: un entero entre 0 y ${MAX_BAGS.toLocaleString('es-PY')}.`;
  const totals = saleTotals(sale);
  if (!Number.isSafeInteger(totals.total) || !Number.isSafeInteger(totals.totalCost)) return 'Los importes superan el máximo permitido.';
  if (sale.discount > totals.subtotal) return 'El descuento no puede superar el importe de las fragancias.';
  if (sale.collected > totals.total) return 'El cobro no puede superar el total de la venta.';
  if (sale.status === 'pagada' && sale.collected !== totals.total) return 'Una venta pagada debe tener el total cobrado.';
  if (sale.status === 'pendiente' && !sale.customer.trim()) return 'Para dejarla pendiente, cargá el nombre de la clienta.';
  if (sale.status === 'pendiente' && sale.collected >= totals.total) return 'Una venta pendiente tiene que tener saldo por cobrar: corregí la seña.';
  const paidAmount = sale.paidAmount ?? 0;
  if (sale.paidAt != null) {
    if (sale.status === 'pendiente') return 'Una venta pendiente no tiene fecha de pago: marcala pagada o borrá el pago.';
    if (typeof sale.paidAt !== 'string' || !isDay(sale.paidAt)) return 'Revisá la fecha del pago.';
    if (sale.paidAt < sale.date) return 'La fecha del pago no puede ser anterior a la venta.';
    if (sale.paidAt > paraguayDate()) return 'La fecha del pago no puede ser futura.';
  }
  if (!Number.isSafeInteger(paidAmount) || paidAmount < 0 || paidAmount > sale.collected || (sale.paidAt == null) !== (paidAmount === 0)) return 'Revisá el monto del pago.';
  return null;
}

export function orderToSale(order: Order, costs: Record<SaleSize, number>, bagCost: number): Sale {
  if (!order.id) throw new Error('El pedido no tiene identificador.');
  const timestamp = order.paidAt || (order.createdAt as { seconds?: number })?.seconds * 1000 || Date.now();
  const items = order.items.filter(item => item.code !== 'GIFT-CARD').map((item) => {
    const ml = Number(item.size.replace(/[^\d]/g, ''));
    const size = `${ml} ML`;
    if (!isSaleSize(size) || !Object.hasOwn(costs, size)) throw new Error(`Presentación no reconocida: ${item.size}.`);
    return { code: item.code, name: item.name, size, quantity: item.quantity, unitPrice: item.price, unitCost: costs[size] ?? null };
  });
  const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
  const giftValue = order.items.filter(item => item.code === 'GIFT-CARD').reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discount = order.discountAmount ?? subtotal - (order.total - giftValue);
  return {
    id: `web_${order.id}`, sourceOrderId: order.id, sourceOrderCode: order.orderId,
    date: paraguayDate(timestamp), customer: order.name, phone: order.phone, channel: 'Web',
    paymentMethod: /tarjeta|pagopar/i.test(order.paymentMethod) ? 'Tarjeta' : 'Transferencia',
    status: 'pagada', items, discount,
    deliveryCharged: order.shippingCost || 0, deliveryActual: 0, otherCosts: 0, bags: DEFAULT_BAGS, bagCost,
    collected: subtotal - discount + (order.shippingCost || 0),
    notes: 'Pedido web confirmado. Revisar el costo real del delivery y las comisiones de cobro.',
  };
}

export function csvCell(value: string | number): string {
  let text = String(value);
  // Evitar que nombres y notas se ejecuten como fórmulas al abrir en Sheets/Excel.
  if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function salesCsv(sales: Sale[]): string {
  const rows: (string | number)[][] = [[
    'Venta', 'Fecha', 'COD', 'Fragancia', 'Cliente', 'ML', 'Cantidad', 'PV', 'Total productos',
    'Descuento venta', 'Delivery cobrado', 'Delivery real', 'Dif delivery', 'Costo UN', 'Total costo producto',
    'Otros costos venta', 'Total venta', 'Cobrado', 'Saldo', 'Ganancia venta', 'Estado', 'Canal', 'Pago', 'Pedido web', 'Notas',
    'Bolsas', 'Costo bolsas',
  ]];
  for (const sale of sales) {
    const t = saleTotals(sale);
    sale.items.forEach((item, index) => rows.push([
      sale.id, sale.date, item.code, item.name, sale.customer, item.size.replace(' ML', ''), item.quantity,
      item.unitPrice, item.unitPrice * item.quantity, index ? '' : sale.discount,
      index ? '' : sale.deliveryCharged, index ? '' : sale.deliveryActual, index ? '' : t.deliveryDifference,
      item.unitCost ?? '', item.unitCost == null ? '' : item.unitCost * item.quantity,
      index ? '' : sale.otherCosts, index ? '' : t.total, index ? '' : sale.collected, index ? '' : t.balance,
      index ? '' : (t.profit ?? ''), sale.status, sale.channel, sale.paymentMethod, sale.sourceOrderCode || '', sale.notes,
      index ? '' : (sale.bags ?? ''), index || sale.bags == null ? '' : t.bagsCost,
    ]));
  }
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
}
