import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// سقف الخصم المسموح به بلا موافقة مدير. قاعدتان: نسبة للتجزئة، ونسبة أعلى (عادة) للجملة عندما تبلغ
// كمية الفاتورة (بالوحدة الأساسية) الحد الأدنى المحدد. بلا صف محفوظ في discount_policies = الافتراضي
// القديم (تجزئة 40٪، جملة من 50 قطعة فأكثر بسقف 55٪) الذي كان مطبقًا قبل وجود هذه الميزة.
export const DEFAULT_DISCOUNT_POLICY = {
  retail_discount_cap_percent: new Prisma.Decimal(40),
  bulk_min_quantity: 50,
  bulk_discount_cap_percent: new Prisma.Decimal(55),
};

// البيع بالجملة موقوف بطلب المالك (25 ديسمبر 2026). لإعادته اجعلها true؛ السياسة المحفوظة باقية كما هي.
export const WHOLESALE_ENABLED: boolean = false;

export type DiscountPolicy = typeof DEFAULT_DISCOUNT_POLICY;

function isMigrationMissing(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

export async function getActiveDiscountPolicy(): Promise<DiscountPolicy> {
  try {
    const latest = await prisma.discount_policies.findFirst({ orderBy: { updated_at: "desc" } });
    return latest ?? DEFAULT_DISCOUNT_POLICY;
  } catch (error) {
    if (isMigrationMissing(error)) return DEFAULT_DISCOUNT_POLICY;
    throw error;
  }
}

/** سقف الخصم (كنسبة من إجمالي 0-1) النافذ لفاتورة بهذه الكمية الإجمالية (بالوحدة الأساسية). */
export function discountCapFraction(policy: DiscountPolicy, totalQuantity: number) {
  const percent = WHOLESALE_ENABLED && totalQuantity >= policy.bulk_min_quantity ? policy.bulk_discount_cap_percent : policy.retail_discount_cap_percent;
  return new Prisma.Decimal(percent).div(100);
}
