// تحويل وحدات البيع (علبة/شريط) إلى الوحدة الأساسية التي يُحفظ بها المخزون. دوال نقية بلا قاعدة بيانات.

/** الكمية بالوحدة الأساسية، أو null إن لم يكن الناتج عددًا صحيحًا موجبًا. */
export function toBaseQuantity(quantity: number, factor: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(factor) || factor < 1) return null;
  const base = quantity * factor;
  return Number.isSafeInteger(base) ? base : null;
}

/** تكلفة الوحدة الأساسية، أو null إن لم تنقسم تكلفة العبوة بالقرش بالضبط (حتى لا يضيع أي مبلغ بالتقريب). */
export function toBaseCost(unitCost: number, factor: number) {
  if (!Number.isFinite(unitCost) || unitCost <= 0 || !Number.isSafeInteger(factor) || factor < 1) return null;
  const cents = Math.round(unitCost * 100);
  return cents % factor === 0 && cents >= factor ? cents / factor / 100 : null;
}
