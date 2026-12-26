import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { isSameOrigin } from "@/lib/request-security";

// أسعار الموردين تكشف التكلفة.
const seesQuotes = (role: string) => can(role, "medicine.edit") || can(role, "purchase.create");
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "\u0633\u062c\u0644 \u0627\u0644\u062f\u062e\u0648\u0644 \u0623\u0648\u0644\u0627\u064b." }, { status: 401 });
  // قائمة فارغة بدل الرفض: الشاشة تحمّل كل بياناتها دفعة واحدة.
  if (!seesQuotes(user.role)) return NextResponse.json({ quotes: [] });
  const id = new URL(request.url).searchParams.get("medicineId");
  const quotes = await prisma.supplier_quotes.findMany({
    where: {
      ...(id ? { medicine_id: id } : {}),
      OR: [{ valid_until: null }, { valid_until: { gte: new Date() } }],
    },
    include: { medicines: { select: { id: true, name_ar: true, strength: true } }, suppliers: { select: { id: true, name: true } } },
    orderBy: { quoted_at: "desc" },
    take: 1000,
  });
  return NextResponse.json({ quotes });
}
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Request failed." }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "مصدر الطلب غير موثوق." }, { status: 403 });
  if (!seesQuotes(user.role)) return NextResponse.json({ error: "إضافة عروض الموردين تحتاج صلاحية صيدلي أو مدير." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const sourceItems = Array.isArray(body.items) ? body.items : [body];
    if (sourceItems.length < 1 || sourceItems.length > 500) {
      return NextResponse.json({ error: "يجب أن يحتوي الاستيراد على 1 إلى 500 عرض." }, { status: 400 });
    }
    const sourceFile = typeof body.source_file === "string" ? body.source_file.slice(0, 200) : null;
    const rows = sourceItems.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("بيانات العرض غير صالحة.");
      const row = item as Record<string, unknown>;
      const medicine_id = typeof row.medicine_id === "string" ? row.medicine_id : "";
      const supplier_id = typeof row.supplier_id === "string" ? row.supplier_id : "";
      const price = Number(row.unit_price);
      const packageQuantity = row.package_quantity == null || row.package_quantity === "" ? null : Number(row.package_quantity);
      const validUntil = typeof row.valid_until === "string" && row.valid_until ? new Date(row.valid_until) : null;
      if (!medicine_id || !supplier_id || !Number.isFinite(price) || price <= 0 || price > 100000000 ||
          (packageQuantity !== null && (!Number.isFinite(packageQuantity) || packageQuantity <= 0 || packageQuantity > 1000000)) ||
          (validUntil && Number.isNaN(validUntil.getTime()))) throw new Error("تحقق من الدواء والمورد والسعر والعبوة وتاريخ الصلاحية.");
      return {
        medicine_id,
        supplier_id,
        unit_price: price.toFixed(2),
        currency: typeof row.currency === "string" ? row.currency.slice(0, 10) : "SDG",
        package_unit: typeof row.package_unit === "string" ? row.package_unit.slice(0, 100) : null,
        package_quantity: packageQuantity,
        valid_until: validUntil,
        source_file: sourceFile ?? (typeof row.source_file === "string" ? row.source_file.slice(0, 200) : null),
      };
    });
    const medicineIds = [...new Set(rows.map((row) => row.medicine_id))];
    const supplierIds = [...new Set(rows.map((row) => row.supplier_id))];
    const [medicines, suppliers] = await Promise.all([
      prisma.medicines.findMany({ where: { id: { in: medicineIds }, is_active: true }, select: { id: true } }),
      prisma.suppliers.findMany({ where: { id: { in: supplierIds }, is_active: true }, select: { id: true } }),
    ]);
    if (medicines.length !== medicineIds.length || suppliers.length !== supplierIds.length) {
      return NextResponse.json({ error: "تتضمن البيانات دواءً أو موردًا غير نشط أو غير موجود." }, { status: 400 });
    }
    const quotes = await prisma.$transaction(async (tx) => {
      const created: Awaited<ReturnType<typeof tx.supplier_quotes.create>>[] = [];
      for (const row of rows) {
        const quote = await tx.supplier_quotes.create({ data: row });
        await tx.audit_log.create({
          data: {
            user_id: user.id,
            action: "supplier_quote.create",
            table_name: "supplier_quotes",
            record_id: quote.id,
            new_data: { medicine_id: row.medicine_id, supplier_id: row.supplier_id, unit_price: row.unit_price, source_file: row.source_file },
          },
        });
        created.push(quote);
      }
      return created;
    });
    return NextResponse.json({ quote: quotes[0], quotes }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر حفظ عروض المورد." }, { status: 400 });
  }
}

