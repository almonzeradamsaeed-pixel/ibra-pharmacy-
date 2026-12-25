// مطابقة تصريح الخصم مع الفاتورة: التصريح صالح فقط للسلة نفسها بالمبلغ نفسه.

export type DiscountLine = { inventory_id: string; quantity: number; unit_price: { toString(): string } | string | number };

export const DISCOUNT_APPROVAL_TTL_MS = 30 * 60_000;

function fingerprint(lines: DiscountLine[]) {
  return lines.map((line) => `${line.inventory_id}:${line.quantity}:${Number(line.unit_price.toString()).toFixed(2)}`).sort().join("|");
}

export function sameDiscountRequest(payload: unknown, sale: { discount: string; total: string; lines: DiscountLine[] }) {
  if (!payload || typeof payload !== "object") return false;
  const stored = payload as { requested_discount?: unknown; sale_total?: unknown; items?: unknown };
  return stored.requested_discount === sale.discount && stored.sale_total === sale.total &&
    Array.isArray(stored.items) && fingerprint(stored.items as DiscountLine[]) === fingerprint(sale.lines);
}
