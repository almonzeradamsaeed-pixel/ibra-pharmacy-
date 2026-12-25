// مراجعة الأسعار. دالة نقية بلا قاعدة بيانات. profit_margin تُفهم نسبة ربح على التكلفة.
export const VELOCITY_DAYS = 30;

export type PriceRow = {
  medicine_id: string;
  name: string;
  sold: number;
  selling_price: number;
  cost_price: number | null;
  markup_percent: number | null;
  target_percent: number | null;
  below_cost: boolean;
  below_target: boolean;
};

type Money = { toString(): string };
type Medicine = {
  id: string;
  name_ar: string;
  profit_margin: Money | null;
  inventory: Array<{ selling_price: Money; cost_price: Money | null }>;
};

export function buildPriceReview(medicines: Medicine[], sold: Map<string, number>): PriceRow[] {
  const rows: PriceRow[] = [];
  for (const medicine of medicines) {
    // أسوأ دفعة متوفرة: الأقل هامشًا.
    const batches = medicine.inventory.map((batch) => {
      const price = Number(batch.selling_price.toString());
      const cost = batch.cost_price === null ? 0 : Number(batch.cost_price.toString());
      return { price, cost: cost > 0 ? cost : null, markup: cost > 0 ? ((price - cost) / cost) * 100 : null };
    });
    if (!batches.length) continue;
    const worst = batches.reduce((a, b) => ((b.markup ?? Infinity) < (a.markup ?? Infinity) ? b : a));
    const target = Number(medicine.profit_margin?.toString() ?? 0) || null;
    rows.push({
      medicine_id: medicine.id,
      name: medicine.name_ar,
      sold: sold.get(medicine.id) ?? 0,
      selling_price: worst.price,
      cost_price: worst.cost,
      markup_percent: worst.markup === null ? null : Math.round(worst.markup * 10) / 10,
      target_percent: target,
      below_cost: worst.cost !== null && worst.price < worst.cost,
      below_target: worst.markup !== null && target !== null && worst.markup < target,
    });
  }
  const rank = (row: PriceRow) => (row.below_cost ? 0 : row.below_target ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || b.sold - a.sold || a.name.localeCompare(b.name, "ar"));
}
