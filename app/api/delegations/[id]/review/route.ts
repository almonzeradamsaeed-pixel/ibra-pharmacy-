import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "بيانات المراجعة غير صالحة." }, { status: 400 }); }
  const decision = body.decision === "accept" || body.decision === "reverse" ? body.decision : null;
  const actionId = typeof body.temporary_action_id === "string" ? body.temporary_action_id : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : "";
  if (!decision || !actionId) return NextResponse.json({ error: "اختر التغيير وقرار مراجعته." }, { status: 400 });
  const { id } = await context.params;

  try {
    const action = await prisma.$transaction(async (tx) => {
      const delegation = await tx.temporary_delegations.findUnique({ where: { id } });
      if (!delegation || delegation.absent_user_id !== user.id) throw new Error("NOT_REVIEWER");
      if (delegation.status === "active" || delegation.status === "reviewed") throw new Error("NOT_READY");
      const row = await tx.temporary_actions.findFirst({
        where: { id: actionId, delegation_id: id, status: "pending_review" },
      });
      if (!row) throw new Error("ACTION_NOT_FOUND");
      if (decision === "reverse") {
        const oldData = row.old_data && typeof row.old_data === "object" && !Array.isArray(row.old_data)
          ? row.old_data as Record<string, unknown>
          : {};
        const newData = row.new_data && typeof row.new_data === "object" && !Array.isArray(row.new_data)
          ? row.new_data as Record<string, unknown>
          : {};
        if (row.action === "medicine.price_adjust") {
          const prices = Array.isArray(oldData.prices) ? oldData.prices : [];
          for (const entry of prices) {
            if (!entry || typeof entry !== "object") throw new Error("BAD_PRICE_HISTORY");
            const priceRow = entry as Record<string, unknown>;
            if (typeof priceRow.inventory_id !== "string" || typeof priceRow.selling_price !== "string") throw new Error("BAD_PRICE_HISTORY");
            await tx.inventory.update({
              where: { id: priceRow.inventory_id },
              data: { selling_price: new Prisma.Decimal(priceRow.selling_price), last_updated: new Date() },
            });
          }
        } else if (row.action === "purchase_order.approve") {
          const changed = await tx.purchase_orders.updateMany({
            where: { id: row.entity_id, status: "approved", receipt_confirmed: false },
            data: { status: "cancelled", approved_by: null, updated_at: new Date() },
          });
          if (changed.count !== 1) throw new Error("PURCHASE_ALREADY_USED");
        } else {
          throw new Error("ACTION_NOT_REVERSIBLE");
        }
        await tx.audit_log.create({
          data: {
            user_id: user.id,
            action: "temporary_action.reversed",
            table_name: row.entity_type,
            record_id: row.entity_id,
            old_data: newData as Prisma.InputJsonObject,
            new_data: oldData as Prisma.InputJsonObject,
          },
        });
      }

      const updated = await tx.temporary_actions.update({
        where: { id: row.id },
        data: { status: "reviewed", reviewed_by: user.id, reviewed_at: new Date(), review_decision: decision },
      });
      const pendingActions = await tx.temporary_actions.count({ where: { delegation_id: id, status: "pending_review" } });
      if (pendingActions === 0) {
        await tx.temporary_delegations.update({
          where: { id },
          data: { status: "reviewed", reviewed_at: new Date(), review_decision: decision, review_notes: notes || null },
        });
      }
      await tx.audit_log.create({
        data: { user_id: user.id, action: "temporary_delegation.reviewed", table_name: "temporary_delegations", record_id: id, new_data: { decision, temporary_action_id: row.id, notes } },
      });
      return updated;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ action });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "NOT_REVIEWER") return NextResponse.json({ error: "المراجعة متاحة للمدير الغائب فقط." }, { status: 403 });
    if (code === "NOT_READY") return NextResponse.json({ error: "لا يمكن مراجعة التفويض قبل عودة المدير." }, { status: 409 });
    if (code === "ACTION_NOT_FOUND") return NextResponse.json({ error: "لا توجد تغييرات معلقة لهذا التفويض." }, { status: 404 });
    if (code === "PURCHASE_ALREADY_USED") return NextResponse.json({ error: "لا يمكن عكس أمر شراء استُلم بالفعل أو تغيرت حالته." }, { status: 409 });
    if (code === "ACTION_NOT_REVERSIBLE" || code === "BAD_PRICE_HISTORY") return NextResponse.json({ error: "بيانات التغيير لا تسمح بعكس آمن." }, { status: 409 });
    return NextResponse.json({ error: "تعذرت مراجعة التغيير المؤقت." }, { status: 400 });
  }
}
