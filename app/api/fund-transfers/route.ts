import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  try {
    const transfers = await prisma.fund_transfers.findMany({
      orderBy: { transferred_at: "desc" },
      take: 100,
      include: { source_method: { select: { code: true, name: true } }, destination_method: { select: { code: true, name: true } } },
    });
    return NextResponse.json({ transfers });
  } catch {
    return NextResponse.json({ transfers: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "transfer.create")) return NextResponse.json({ error: "ليست لديك صلاحية تنفيذ التحويلات." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const requestKey = typeof body.request_key === "string"
      ? body.request_key.trim().slice(0, 120)
      : request.headers.get("x-idempotency-key")?.trim().slice(0, 120) || null;
    if (requestKey) {
      const existingTransfer = await prisma.fund_transfers.findUnique({ where: { request_key: requestKey } });
      if (existingTransfer) return NextResponse.json({ transfer: existingTransfer, replayed: true }, { status: 200 });
      const existingApproval = await prisma.approvals.findUnique({ where: { request_key: requestKey } });
      if (existingApproval) return NextResponse.json({ approval_id: existingApproval.id, status: existingApproval.status, replayed: true }, { status: 200 });
    }
    const sourceCode = typeof body.source_method === "string" ? body.source_method.trim() : "";
    const destinationCode = typeof body.destination_method === "string" ? body.destination_method.trim() : "";
    const amount = Number(body.amount);
    const commission = Number(body.commission ?? 0);
    const operationReference = typeof body.operation_reference === "string" ? body.operation_reference.trim().slice(0, 150) : "";
    if (!sourceCode || !destinationCode || sourceCode === destinationCode ||
      !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(commission) || commission < 0) {
      return NextResponse.json({ error: "بيانات التحويل غير صالحة." }, { status: 400 });
    }
    const [source, destination] = await Promise.all([
      prisma.payment_methods.findFirst({ where: { code: sourceCode, is_active: true } }),
      prisma.payment_methods.findFirst({ where: { code: destinationCode, is_active: true } }),
    ]);
    if (!source || !destination) return NextResponse.json({ error: "وسيلة المصدر أو الوجهة غير مفعلة." }, { status: 400 });
    if (destination.operation_reference && !operationReference) return NextResponse.json({ error: "رقم العملية مطلوب لهذه الوسيلة." }, { status: 400 });

    if (commission > 0) {
      const entityId = randomUUID();
      const approval = await prisma.approvals.create({
        data: {
          request_key: requestKey,
          requested_by: user.id,
          entity_type: "fund_transfer",
          entity_id: entityId,
          action: "fund_transfer.create",
          status: "pending",
          request_data: {
            summary: "اعتماد عمولة تحويل",
            operation: "fund_transfer.create",
            payload: {
              source_method_id: source.id,
              destination_method_id: destination.id,
              amount: amount.toFixed(2),
              commission: commission.toFixed(2),
              operation_reference: operationReference || null,
              executed_by: user.id,
              branch_id: typeof body.branch_id === "string" ? body.branch_id : null,
            },
          },
        },
      });
      await prisma.audit_log.create({
        data: { user_id: user.id, action: "fund_transfer.requested", table_name: "fund_transfers", record_id: entityId, new_data: { source: sourceCode, destination: destinationCode, amount, commission, approval_id: approval.id } },
      });
      return NextResponse.json({ approval_id: approval.id, status: "pending", message: "يتطلب اعتماد عمولة التحويل." }, { status: 202 });
    }

    const transfer = await prisma.$transaction(async (tx) => {
      const created = await tx.fund_transfers.create({
        data: {
          id: randomUUID(),
          request_key: requestKey,
          source_method_id: source.id,
          destination_method_id: destination.id,
          amount: new Prisma.Decimal(amount.toFixed(2)),
          commission: new Prisma.Decimal("0"),
          operation_reference: operationReference || null,
          executed_by: user.id,
          branch_id: typeof body.branch_id === "string" ? body.branch_id : null,
          shift_id: typeof body.shift_id === "string" ? body.shift_id : null,
          status: "approved",
        },
      });
      await tx.audit_log.create({
        data: { user_id: user.id, action: "fund_transfer.created", table_name: "fund_transfers", record_id: created.id, new_data: { source: sourceCode, destination: destinationCode, amount: amount.toFixed(2) } },
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ transfer }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "رقم عملية التحويل مكرر." }, { status: 409 });
    }
    return NextResponse.json({ error: "تعذر تسجيل التحويل." }, { status: 400 });
  }
}
