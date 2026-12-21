import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "report.view") && !can(user.role, "medicine.view")) {
    return NextResponse.json({ error: "ليست لديك صلاحية عرض النواقص." }, { status: 403 });
  }
  try {
    const requests = await prisma.shortage_requests.findMany({
      where: { status: "open" },
      orderBy: { created_at: "desc" },
      take: 300,
      include: { medicines: { select: { id: true, name_ar: true, name_en: true } } },
    });
    const totals = new Map<string, { medicine_id: string; medicine_name: string; requested_qty: number; request_count: number }>();
    for (const request of requests) {
      const current = totals.get(request.medicine_id) ?? {
        medicine_id: request.medicine_id,
        medicine_name: request.medicine_name,
        requested_qty: 0,
        request_count: 0,
      };
      current.requested_qty += request.requested_qty;
      current.request_count += 1;
      totals.set(request.medicine_id, current);
    }
    return NextResponse.json({
      requests,
      ranked: [...totals.values()].sort((a, b) => b.request_count - a.request_count || b.requested_qty - a.requested_qty),
    });
  } catch {
    return NextResponse.json({ requests: [], ranked: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const medicineId = typeof body.medicine_id === "string" ? body.medicine_id : "";
    const medicineName = typeof body.medicine_name === "string" ? body.medicine_name.trim().slice(0, 200) : "";
    const quantity = Number(body.requested_qty ?? 1);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
      return NextResponse.json({ error: "الكمية المطلوبة غير صالحة." }, { status: 400 });
    }
    const medicine = medicineId
      ? await prisma.medicines.findUnique({ where: { id: medicineId }, select: { id: true, name_ar: true, is_active: true } })
      : null;
    if (medicineId && (!medicine || medicine.is_active === false)) {
      return NextResponse.json({ error: "الدواء غير مسجل أو غير نشط." }, { status: 400 });
    }
    const name = medicine?.name_ar ?? medicineName;
    if (!medicine && !name) return NextResponse.json({ error: "أدخل اسم الدواء المطلوب." }, { status: 400 });
    if (!medicineId) return NextResponse.json({ error: "التسجيل السريع يحتاج دواءً مسجلًا." }, { status: 400 });

    const shortage = await prisma.shortage_requests.create({
      data: {
        medicine_id: medicine!.id,
        medicine_name: name,
        requested_qty: quantity,
        reported_by: user.id,
        branch_id: typeof body.branch_id === "string" ? body.branch_id : null,
      },
    });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "shortage.requested", table_name: "shortage_requests", record_id: shortage.id, new_data: { medicine_id: shortage.medicine_id, requested_qty: quantity } },
    });
    return NextResponse.json({ shortage }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return NextResponse.json({ error: "ترحيل مراقبة النواقص غير مطبق بعد." }, { status: 503 });
    }
    return NextResponse.json({ error: "تعذر تسجيل طلب النقص." }, { status: 400 });
  }
}
