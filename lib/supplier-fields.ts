// حقول المورد الاختيارية: تُقرأ فقط الحقول المرسلة.
export type SupplierDetails = {
  contact_person?: string | null;
  tax_number?: string | null;
  license_number?: string | null;
  payment_terms?: "cash" | "credit" | null;
  credit_days?: number | null;
};

const TEXT_LIMITS = { contact_person: 100, tax_number: 50, license_number: 50 } as const;

export function supplierDetails(body: Record<string, unknown>): { data: SupplierDetails } | { error: string } {
  const data: SupplierDetails = {};
  for (const key of Object.keys(TEXT_LIMITS) as Array<keyof typeof TEXT_LIMITS>) {
    if (!(key in body)) continue;
    const value = body[key];
    data[key] = typeof value === "string" ? value.trim().slice(0, TEXT_LIMITS[key]) || null : null;
  }
  if ("payment_terms" in body || "credit_days" in body) {
    const terms = body.payment_terms || null;
    if (terms !== null && terms !== "cash" && terms !== "credit") return { error: "شروط الدفع: نقداً أو آجل." };
    const raw = body.credit_days;
    const days = raw === undefined || raw === null || raw === "" ? null : Number(raw);
    if (terms === "credit" && days !== null && (!Number.isInteger(days) || days < 1 || days > 365))
      return { error: "مدة السداد من 1 إلى 365 يوماً." };
    data.payment_terms = terms;
    data.credit_days = terms === "credit" ? days : null;
  }
  return { data };
}
