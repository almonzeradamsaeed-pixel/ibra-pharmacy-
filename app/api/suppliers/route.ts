import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { supplierDetails } from "@/lib/supplier-fields";

export async function GET(request: Request) {
  if (!await getCurrentUser()) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const term = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100);
  const suppliers = await prisma.suppliers.findMany({
    where: { is_active: true, ...(term ? { name: { contains: term, mode: "insensitive" } } : {}) },
    orderBy: { name: "asc" },
    take: 200,
    include: { _count: { select: { medicines: true, purchase_orders: true, supplier_quotes: true } } },
  });
  return NextResponse.json({ suppliers });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 150) return NextResponse.json({ error: "أدخل اسم المورد." }, { status: 400 });
    const details = supplierDetails(body);
    if ("error" in details) return NextResponse.json({ error: details.error }, { status: 400 });
    const supplier = await prisma.suppliers.create({
      data: {
        name,
        ...details.data,
        phone: typeof body.phone === "string" ? body.phone.trim().slice(0, 30) || null : null,
        email: typeof body.email === "string" ? body.email.trim().slice(0, 100) || null : null,
        address: typeof body.address === "string" ? body.address.trim() || null : null,
      },
    });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "supplier.create", table_name: "suppliers", record_id: supplier.id, new_data: { name } },
    });
    return NextResponse.json({ supplier }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "تعذر حفظ المورد." }, { status: 400 });
  }
}
