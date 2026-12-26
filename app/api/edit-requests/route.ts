import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";
import { isSameOrigin } from "@/lib/request-security";

const AREAS = ["Users", "Settings"];

/** مدير النظام يراجع كل الطلبات، ومدير الفرع طلبات موظفي فروعه، وغيرهما يرى طلباته فقط. */
async function scope(user: { id: string; role: string }): Promise<{ canReview: boolean; canApply: boolean; where: Prisma.edit_requestsWhereInput }> {
  const role = normalizeRole(user.role);
  if (role === "system_admin") return { canReview: true, canApply: true, where: {} };
  if (role === "branch_manager") {
    const branches = await prisma.user_branches.findMany({ where: { user_id: user.id }, select: { branch_id: true } });
    return { canReview: true, canApply: false, where: { requester: { user_branches: { some: { branch_id: { in: branches.map((b) => b.branch_id) } } } } } };
  }
  return { canReview: false, canApply: false, where: { requested_by: user.id } };
}

function failure(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
    return NextResponse.json({ error: "ترحيل طلبات التعديل غير مطبق بعد." }, { status: 503 });
  }
  return NextResponse.json({ error: "تعذر تنفيذ الطلب." }, { status: 500 });
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const { canReview, canApply, where } = await scope(user);
    const requests = await prisma.edit_requests.findMany({
      where,
      orderBy: { created_at: "desc" },
      take: 200,
      include: { requester: { select: { full_name: true } } },
    });
    return NextResponse.json({ canReview, canApply, requests });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || !isSameOrigin(request)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    if ((await scope(user)).canReview) return NextResponse.json({ error: "الطلبات للموظفين والصيادلة فقط." }, { status: 403 });
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const area = typeof body.targetArea === "string" ? body.targetArea : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    if (!AREAS.includes(area) || !description || description.length > 1000) {
      return NextResponse.json({ error: "اكتب التعديل المطلوب (حتى 1000 حرف)." }, { status: 400 });
    }
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.edit_requests.create({ data: { requested_by: user.id, target_area: area, description } });
      await tx.audit_log.create({ data: { user_id: user.id, action: "edit_request.created", table_name: "edit_requests", record_id: row.id, new_data: { area } } });
      return row;
    });
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

/** Approved أو Rejected ثم Applied. الموافقة لا تغيّر شيئًا تلقائيًا؛ المدير ينفذ التعديل ثم يؤكده. */
export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user || !isSameOrigin(request)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const { canReview, canApply, where } = await scope(user);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const status = body.status;
    if (status !== "Approved" && status !== "Rejected" && status !== "Applied") return NextResponse.json({ error: "حالة غير صالحة." }, { status: 400 });
    if (!canReview || (status === "Applied" && !canApply)) return NextResponse.json({ error: "ليست لديك صلاحية." }, { status: 403 });
    const now = new Date();
    const changed = await prisma.$transaction(async (tx) => {
      // شرط الحالة السابقة داخل التحديث نفسه يمنع التكرار عند الضغط المتزامن.
      const result = await tx.edit_requests.updateMany({
        where: { AND: [where, { id, status: status === "Applied" ? "Approved" : "Pending" }] },
        data: status === "Applied" ? { status, applied_by: user.id, applied_at: now } : { status, decided_by: user.id, decided_at: now },
      });
      if (result.count) await tx.audit_log.create({ data: { user_id: user.id, action: "edit_request." + status.toLowerCase(), table_name: "edit_requests", record_id: id } });
      return result.count;
    });
    if (!changed) return NextResponse.json({ error: "الطلب غير موجود أو سبق البت فيه." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return failure(error);
  }
}
