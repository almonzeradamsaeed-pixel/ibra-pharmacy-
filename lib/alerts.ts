// حساب تنبيهات المخزون. دالة نقية بلا قاعدة بيانات.
export const EXPIRING_SOON_DAYS = 90;

export type StockAlert = {
  type: "expired" | "out" | "low" | "expiring";
  medicine_id: string;
  name: string;
  batch: string | null;
  quantity: number;
  expiry_date: string | null;
  suggested: number | null;
};

type Medicine = {
  id: string;
  name_ar: string;
  reorder_level: number;
  reorder_settings: { reorder_level: number; target_stock: number } | null;
  inventory: Array<{ batch_number: string | null; quantity: number; expiry_date: Date | null }>;
};

export function buildAlerts(medicines: Medicine[], now: Date): StockAlert[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const soon = today + EXPIRING_SOON_DAYS * 86_400_000;
  const alerts: StockAlert[] = [];
  for (const medicine of medicines) {
    const base = { medicine_id: medicine.id, name: medicine.name_ar };
    let sellable = 0;
    for (const batch of medicine.inventory) {
      if (batch.quantity <= 0) continue;
      const expiry = batch.expiry_date?.getTime();
      const expired = expiry !== undefined && expiry < today;
      if (!expired) sellable += batch.quantity;
      if (expired || (expiry !== undefined && expiry <= soon)) {
        alerts.push({ ...base, type: expired ? "expired" : "expiring", batch: batch.batch_number, quantity: batch.quantity, expiry_date: batch.expiry_date!.toISOString().slice(0, 10), suggested: null });
      }
    }
    const level = medicine.reorder_settings?.reorder_level ?? medicine.reorder_level;
    const target = medicine.reorder_settings?.target_stock ?? level;
    if (sellable === 0 || sellable <= level) {
      alerts.push({ ...base, type: sellable === 0 ? "out" : "low", batch: null, quantity: sellable, expiry_date: null, suggested: target > sellable ? target - sellable : null });
    }
  }
  const order = { expired: 0, out: 1, low: 2, expiring: 3 };
  return alerts.sort((a, b) => order[a.type] - order[b.type] || a.name.localeCompare(b.name, "ar"));
}
