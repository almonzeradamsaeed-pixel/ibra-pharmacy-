import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";
import { WHOLESALE_ENABLED } from "@/lib/discount-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const branches = normalizeRole(user.role) === "system_admin" ? null
      : (await prisma.user_branches.findMany({ where: { user_id: user.id }, select: { branch_id: true } })).map((row) => row.branch_id);
    const sales = await prisma.outside_shift_sales.findMany({ where: branches ? { branch_id: { in: branches } } : {}, orderBy: { created_at: "desc" }, take: 300 });
    return NextResponse.json({ sales });
  } catch {
    return NextResponse.json({ sales: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const saleId = typeof body.sale_id === "string" ? body.sale_id : "";
    if (body.wholesale === true && !WHOLESALE_ENABLED) return NextResponse.json({ error: "البيع بالجملة موقوف حاليًا." }, { status: 409 });
    if (!saleId) return NextResponse.json({ error: "معرف الفاتورة مطلوب." }, { status: 400 });
    const sale = await prisma.sales.findUnique({ where: { id: saleId }, select: { id: true, shift_id: true, branch_id: true } });
    if (!sale) return NextResponse.json({ error: "الفاتورة غير موجودة." }, { status: 400 });
    const membership = await prisma.user_branches.findFirst({ where: { user_id: user.id, branch_id: sale.branch_id ?? undefined }, select: { branch_id: true } });
    if (!membership) return NextResponse.json({ error: "العملية خارج صلاحية فرع موظف الوردية." }, { status: 403 });
    const record = await prisma.outside_shift_sales.create({
      data: {
        sale_id: saleId,
        seller_id: user.id,
        branch_id: sale.branch_id,
        shift_id: typeof body.shift_id === "string" ? body.shift_id : sale.shift_id,
        wholesale: body.wholesale === true,
      },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "outside_shift_sale.pending", table_name: "outside_shift_sales", record_id: record.id, new_data: { sale_id: saleId, wholesale: body.wholesale === true } } });
    return NextResponse.json({ sale: record, status: "pending" }, { status: 202 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "الفاتورة مسجلة للبيع خارج الوردية مسبقًا." }, { status: 409 });
    return NextResponse.json({ error: "تعذر تسجيل البيع خارج الوردية." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "معرف البيع مطلوب." }, { status: 400 });
    const record = await prisma.outside_shift_sales.findUnique({ where: { id } });
    if (!record || record.status !== "pending") return NextResponse.json({ error: "لا توجد عملية معلقة بهذا المعرف." }, { status: 404 });
    const activeShift = await prisma.shifts.findFirst({
      where: { id: record.shift_id ?? undefined, branch_id: record.branch_id ?? undefined, status: "open", responsible_user_id: user.id },
      select: { id: true },
    });
    if (!activeShift) return NextResponse.json({ error: "الموظف ليس مسؤول الوردية المؤكدة." }, { status: 403 });
    if (record.seller_id === user.id) return NextResponse.json({ error: "لا يمكن للموظف تأكيد بيعته بنفسه." }, { status: 403 });
    const updated = await prisma.outside_shift_sales.update({
      where: { id },
      data: { confirmer_id: user.id, confirmed_at: new Date(), status: "confirmed" },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "outside_shift_sale.confirmed", table_name: "outside_shift_sales", record_id: id, new_data: { confirmer_id: user.id, seller_id: record.seller_id } } });
    return NextResponse.json({ sale: updated });
  } catch {
    return NextResponse.json({ error: "تعذر تأكيد عملية البيع خارج الوردية." }, { status: 400 });
  }
}
