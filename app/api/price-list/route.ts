import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { isSameOrigin } from "@/lib/request-security";
import { matchPriceRows, readPriceList } from "@/lib/price-list";

// معاينة فقط: الاعتماد يتم عبر POST /api/supplier-quotes بعد مراجعة المستخدم.
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "مصدر الطلب غير موثوق." }, { status: 403 });
  if (!can(user.role, "medicine.edit")) return NextResponse.json({ error: "استيراد قوائم الأسعار يحتاج صلاحية صيدلي أو مدير." }, { status: 403 });
  try {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > 2 * 1024 * 1024 || !/\.(csv|xlsx|pdf)$/i.test(file.name)) {
      return NextResponse.json({ error: "ارفع ملف CSV أو XLSX أو PDF لا يتجاوز 2 ميغابايت." }, { status: 400 });
    }
    const rows = await readPriceList(Buffer.from(await file.arrayBuffer()), file.name);
    const catalog = await prisma.medicines.findMany({
      where: { is_active: true },
      take: 10000,
      select: { id: true, name_ar: true, name_en: true, strength: true, form: true, barcode: true },
    });
    const matched = matchPriceRows(rows, catalog);
    const wanted = new Set(matched.flatMap((row) => row.candidates));
    const names = Object.fromEntries(catalog.filter((m) => wanted.has(m.id)).map((m) => [m.id, [m.name_ar, m.strength, m.form].filter(Boolean).join(" ")]));
    // رصيد وأسعار المخزون الحالي للعرض أثناء المراجعة فقط.
    const batches = await prisma.inventory.findMany({
      where: { quantity: { gt: 0 } },
      orderBy: { last_updated: "asc" },
      select: { medicine_id: true, quantity: true, cost_price: true, selling_price: true, expiry_date: true },
    });
    const today = new Date(new Date().toISOString().slice(0, 10));
    const stock: Record<string, { quantity: number; cost: string | null; selling: string | null }> = {};
    for (const batch of batches) {
      if (batch.expiry_date && batch.expiry_date < today) continue;
      const entry = stock[batch.medicine_id] ??= { quantity: 0, cost: null, selling: null };
      entry.quantity += batch.quantity;
      entry.cost = batch.cost_price?.toString() ?? entry.cost;
      entry.selling = batch.selling_price?.toString() ?? entry.selling;
    }
    return NextResponse.json({ stock, file_name: file.name.slice(0, 200), rows: matched, names });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر قراءة الملف." }, { status: 400 });
  }
}
