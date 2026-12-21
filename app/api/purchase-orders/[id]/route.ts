import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canApprove, getCurrentUser } from "@/lib/current-user";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!canApprove(user.role)) return NextResponse.json({ error: "اعتماد أوامر الشراء يحتاج مسؤولًا مخولًا." }, { status: 403 });
  const { id } = await context.params;
  const order = await prisma.purchase_orders.findUnique({ where: { id }, select: { receipt_confirmed: true } });
  if (order?.receipt_confirmed) return NextResponse.json({ error: "استلام الفاتورة مقفل ولا يسمح بتغيير حالته مباشرة." }, { status: 409 });
  const body = await request.json().catch(() => null) as { status?: unknown } | null;
  if (body?.status !== "approved" && body?.status !== "cancelled") {
    return NextResponse.json({ error: "القرار غير صالح." }, { status: 400 });
  }
  const result = await prisma.purchase_orders.updateMany({
    where: { id, status: "pending" },
    data: {
      status: body.status,
      ...(body.status === "approved" ? { approved_by: user.id } : {}),
      updated_at: new Date(),
    },
  });
  if (!result.count) return NextResponse.json({ error: "الأمر غير موجود أو سبق اتخاذ قرار فيه." }, { status: 409 });
  await prisma.audit_log.create({
    data: { user_id: user.id, action: "purchase_order." + body.status, table_name: "purchase_orders", record_id: id, new_data: { status: body.status } },
  });
  return NextResponse.json({ success: true, status: body.status });
}
