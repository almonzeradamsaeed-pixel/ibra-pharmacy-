import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { getActiveDiscountPolicy } from "@/lib/discount-policy";

function isMigrationMissing(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

export async function GET() {
  if (!await getCurrentUser()) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const policy = await getActiveDiscountPolicy();
  return NextResponse.json({ policy });
}

// تعديل سياسة الخصم يحفظ صفًا جديدًا (سجل تاريخي)، ولا يعدّل أو يحذف أي صف سابق.
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "system.manage")) {
    return NextResponse.json({ error: "تعديل سياسة الخصم يحتاج صلاحية مدير النظام." }, { status: 403 });
  }
  try {
    const body = await request.json() as Record<string, unknown>;
    const retail = Number(body.retail_discount_cap_percent);
    const bulkMin = Number(body.bulk_min_quantity);
    const bulk = Number(body.bulk_discount_cap_percent);
    if (!Number.isFinite(retail) || retail < 0 || retail > 100) {
      return NextResponse.json({ error: "سقف خصم التجزئة يجب أن يكون نسبة بين 0 و100." }, { status: 400 });
    }
    if (!Number.isSafeInteger(bulkMin) || bulkMin < 1) {
      return NextResponse.json({ error: "الحد الأدنى لكمية الجملة يجب أن يكون عددًا صحيحًا أكبر من صفر." }, { status: 400 });
    }
    if (!Number.isFinite(bulk) || bulk < 0 || bulk > 100) {
      return NextResponse.json({ error: "سقف خصم الجملة يجب أن يكون نسبة بين 0 و100." }, { status: 400 });
    }

    const policy = await prisma.discount_policies.create({
      data: {
        retail_discount_cap_percent: new Prisma.Decimal(retail.toFixed(2)),
        bulk_min_quantity: bulkMin,
        bulk_discount_cap_percent: new Prisma.Decimal(bulk.toFixed(2)),
        updated_by: user.id,
      },
    });
    await prisma.audit_log.create({
      data: {
        user_id: user.id,
        action: "discount_policy.updated",
        table_name: "discount_policies",
        record_id: policy.id,
        new_data: { retail_discount_cap_percent: retail, bulk_min_quantity: bulkMin, bulk_discount_cap_percent: bulk },
      },
    });
    return NextResponse.json({ policy }, { status: 201 });
  } catch (error) {
    if (isMigrationMissing(error)) return NextResponse.json({ error: "ترحيل سياسة الخصم غير مطبق بعد." }, { status: 503 });
    return NextResponse.json({ error: "تعذر حفظ سياسة الخصم." }, { status: 400 });
  }
}
