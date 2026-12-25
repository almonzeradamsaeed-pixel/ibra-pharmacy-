import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { CapabilityPermit } from "@/lib/capabilities";
import { canonicalJson, hashChainReceipt, verifyPermit, verifyHashChainReceipt } from "@/lib/capabilities";
import { prisma } from "@/lib/prisma";
import { appendSecurityEvent } from "@/lib/security-audit";
import { applyApprovedProposal } from "@/lib/proposals";
import { selectedProposal } from "@/lib/pdp";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("بيانات التصريح غير صالحة.");
  return value as Record<string, unknown>;
}

function asPermit(row: { permit_id: string; approval_id: string; digest: string; tool: string; arguments: Prisma.JsonValue; scope: Prisma.JsonValue; expires_at: Date; subject: string; delegated_to: string; signature: string; single_use: boolean }): CapabilityPermit {
  return { version: 1, permit_id: row.permit_id, approval_id: row.approval_id, digest: row.digest, tool: row.tool, arguments: record(row.arguments), scope: record(row.scope) as CapabilityPermit["scope"], expires_at: row.expires_at.toISOString(), single_use: row.single_use as true, issued_by: "pdp_gateway", subject: row.subject, delegated_to: row.delegated_to as "pep_runtime", signature: row.signature };
}

function lockReceiptChain(tx: Prisma.TransactionClient) {
  return tx.$queryRaw<Array<{ locked: unknown }>>(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext('pharmadol_pep_receipts')) AS locked`);
}

async function addReceipt(tx: Prisma.TransactionClient, input: { permitId: string; outcome: "success" | "failure" | "not_attempted"; result: Record<string, unknown> | null }) {
  await lockReceiptChain(tx);
  const previous = await tx.execution_receipts.findFirst({ orderBy: [{ executed_at: "desc" }, { id: "desc" }], select: { current_hash: true } });
  const receiptId = randomUUID();
  const executedAt = new Date();
  const payload = { receipt_id: receiptId, permit_id: input.permitId, outcome: input.outcome, executed_at: executedAt.toISOString(), result: input.result };
  const signed = hashChainReceipt(payload, previous?.current_hash ?? null);
  await tx.execution_receipts.create({ data: { id: receiptId, permit_id: input.permitId, outcome: input.outcome, result: input.result as Prisma.InputJsonObject | undefined, executed_at: executedAt, previous_hash: previous?.current_hash ?? null, current_hash: signed.current_hash, signature: signed.signature } });
  return { receipt_id: receiptId, permit_id: input.permitId, outcome: input.outcome, executed_at: executedAt.toISOString(), result: input.result, previous_hash: previous?.current_hash ?? null, current_hash: signed.current_hash, signature: signed.signature };
}

async function recordFailure(permitId: string, message: string, outcome: "failure" | "not_attempted" = "not_attempted") {
  return prisma.$transaction(async (tx) => {
    const permit = await tx.execution_permits.findUnique({ where: { permit_id: permitId } });
    if (!permit || permit.status !== "issued") return null;
    await tx.execution_permits.update({ where: { id: permit.id }, data: { status: "failed", consumed_at: new Date() } });
    const receipt = await addReceipt(tx, { permitId, outcome, result: { code: "pep_rejected", message: message.slice(0, 400) } });
    const approval = await tx.approvals.findUnique({ where: { id: permit.approval_id } });
    if (approval) {
      const data = approval.decision_data && typeof approval.decision_data === "object" && !Array.isArray(approval.decision_data) ? approval.decision_data as Record<string, unknown> : {};
      await tx.approvals.update({ where: { id: approval.id }, data: { decision_data: { ...data, execution_status: "failed", receipt_id: receipt.receipt_id, error: message.slice(0, 400) } as Prisma.InputJsonObject } });
      await appendSecurityEvent(tx, { chainId: approval.entity_id, invocationId: permit.permit_id, eventType: "pep_execution_rejected", actorId: permit.subject, payload: { permit_id: permit.permit_id, receipt_id: receipt.receipt_id, reason: message.slice(0, 400) } });
    }
    return receipt;
  }, { isolationLevel: "Serializable" });
}

async function executeOne(permitId: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.execution_permits.findUnique({ where: { permit_id: permitId }, include: { approval: true } });
      if (!row || row.status !== "issued") return { permit_id: permitId, status: "skipped" };
      const permit = asPermit(row);
      if (permit.delegated_to !== "pep_runtime" || permit.single_use !== true || permit.scope.database !== "pharmadol" || !permit.scope.allowed_operations.includes(permit.tool)) throw new Error("تصريح غير مطابق للنطاق.");
      if (row.expires_at.getTime() <= Date.now()) throw new Error("انتهت صلاحية التصريح.");
      if (!verifyPermit(permit)) throw new Error("فشل التحقق من توقيع أو بصمة التصريح.");
      if (row.approval.status !== "approved" || row.approval.approved_by !== row.subject) throw new Error("لا يوجد اعتماد بشري صالح لهذا التصريح.");
      const decisionData = row.approval.decision_data && typeof row.approval.decision_data === "object" && !Array.isArray(row.approval.decision_data) ? row.approval.decision_data as Record<string, unknown> : {};
      let actual: { operation: string; payload: Record<string, unknown> };
      if (row.approval.entity_type === "ai_proposal") {
        if (typeof decisionData.option !== "string") throw new Error("الخيار المعتمد غير مسجل.");
        const proposal = selectedProposal(row.approval.request_data, decisionData.option);
        actual = { operation: proposal.operation, payload: proposal.payload };
      } else {
        const requestData = record(row.approval.request_data);
        const payload = requestData.payload && typeof requestData.payload === "object" && !Array.isArray(requestData.payload) ? requestData.payload as Record<string, unknown> : {};
        actual = { operation: typeof requestData.operation === "string" ? requestData.operation : row.approval.action, payload };
      }
      if (canonicalJson(actual) !== canonicalJson(permit.arguments) || actual.operation !== permit.tool) throw new Error("البصمة لا تطابق الإجراء المعتمد.");
      const claimed = await tx.execution_permits.updateMany({ where: { id: row.id, status: "issued", expires_at: { gt: new Date() } }, data: { status: "consuming", consumed_at: new Date() } });
      if (claimed.count !== 1) throw new Error("استُهلك التصريح أو انتهت صلاحيته.");
      let result: { entity: string; id: string };
      if (row.approval.entity_type === "ai_proposal" ||
          actual.operation === "medicine.create" ||
          actual.operation === "inventory.add_batch" ||
          actual.operation === "supplier.create" ||
          actual.operation === "supplier_quote.create") {
        result = await applyApprovedProposal(tx, {
          entity_id: row.approval.entity_id,
          request_data: { operation: actual.operation, payload: actual.payload } as Prisma.JsonValue,
        });
      } else if (actual.operation === "medicine.price_adjust") {
        const medicineId = String(actual.payload.medicine_id ?? "");
        const newPrice = Number(actual.payload.new_price);
        const reason = String(actual.payload.reason ?? "").slice(0, 1000);
        if (!medicineId || !Number.isFinite(newPrice) || newPrice <= 0 || !reason) throw new Error("بيانات تعديل السعر غير صالحة.");
        const inventory = await tx.inventory.findMany({ where: { medicine_id: medicineId, quantity: { gt: 0 } }, select: { id: true, batch_number: true, selling_price: true } });
        const oldPrices = inventory.map((batch) => ({ inventory_id: batch.id, batch_number: batch.batch_number, selling_price: batch.selling_price.toFixed(2) }));
        const delegationId = typeof actual.payload.delegation_id === "string" ? actual.payload.delegation_id : null;
        if (delegationId) {
          const delegation = await tx.temporary_delegations.findFirst({
            where: {
              id: delegationId,
              delegate_id: row.approval.requested_by ?? undefined,
              status: "active",
              starts_at: { lte: new Date() },
              ends_at: { gt: new Date() },
              absence: { is: { status: "approved" } },
            },
          });
          if (!delegation) throw new Error("انتهى التفويض أو لم يعد الغياب معتمدًا.");
        }
        for (const batch of inventory) {
          await tx.inventory.update({ where: { id: batch.id }, data: { selling_price: new Prisma.Decimal(newPrice.toFixed(2)), last_updated: new Date() } });
          await tx.audit_log.create({ data: { user_id: row.subject, action: "medicine.price_adjust.executed", table_name: "inventory", record_id: batch.id, old_data: { selling_price: batch.selling_price.toFixed(2) }, new_data: { selling_price: newPrice.toFixed(2), reason } } });
        }
        if (delegationId) {
          await tx.temporary_actions.create({
            data: {
              delegation_id: delegationId,
              actor_id: row.approval.requested_by ?? row.subject,
              entity_type: "medicines",
              entity_id: medicineId,
              action: "medicine.price_adjust",
              old_data: { prices: oldPrices },
              new_data: { new_price: newPrice.toFixed(2), reason, inventory_ids: inventory.map((batch) => batch.id) },
              status: "pending_review",
            },
          });
        }
        result = { entity: "medicines", id: medicineId };
      } else if (actual.operation === "medicine_suggestion.approve") {
        const suggestionId = String(actual.payload.suggestion_id ?? "");
        const targetProfit = Number(actual.payload.target_profit);
        const evaluationDays = Number(actual.payload.evaluation_days);
        if (!suggestionId || !Number.isFinite(targetProfit) || targetProfit <= 0 || !Number.isInteger(evaluationDays)) throw new Error("بيانات اعتماد الاقتراح غير صالحة.");
        await tx.medicine_suggestions.update({
          where: { id: suggestionId },
          data: { status: "approved", target_profit: new Prisma.Decimal(targetProfit.toFixed(2)), evaluation_days: evaluationDays, evaluation_end: new Date(Date.now() + evaluationDays * 24 * 60 * 60_000), approved_by: row.subject, approval_id: row.approval.id },
        });
        result = { entity: "medicine_suggestions", id: suggestionId };
      } else if (actual.operation === "expense.create") {
        const expense = await tx.expenses.create({
          data: {
            id: row.approval.entity_id,
            request_key: typeof row.approval.request_key === "string" ? row.approval.request_key : null,
            category: String(actual.payload.category ?? "").slice(0, 100),
            description: typeof actual.payload.description === "string" ? actual.payload.description.slice(0, 500) : null,
            amount: new Prisma.Decimal(String(actual.payload.amount ?? "0")),
            spent_at: typeof actual.payload.spent_at === "string" ? new Date(actual.payload.spent_at) : new Date(),
            expense_type: typeof actual.payload.expense_type === "string" ? actual.payload.expense_type.slice(0, 20) : "emergency",
            payment_method: typeof actual.payload.payment_method === "string" ? actual.payload.payment_method.slice(0, 20) : "cash",
            branch_id: typeof actual.payload.branch_id === "string" ? actual.payload.branch_id : null,
            shift_id: typeof actual.payload.shift_id === "string" ? actual.payload.shift_id : null,
            approval_id: row.approval.id,
            status: "approved",
            created_by: row.approval.requested_by ?? row.subject,
          },
        });
        result = { entity: "expenses", id: expense.id };
      } else if (actual.operation === "fund_transfer.create") {
        const sourceMethodId = String(actual.payload.source_method_id ?? "");
        const destinationMethodId = String(actual.payload.destination_method_id ?? "");
        if (!sourceMethodId || !destinationMethodId) throw new Error("وسيلتا التحويل غير مسجلتين.");
        const transfer = await tx.fund_transfers.create({
          data: {
            id: row.approval.entity_id,
            request_key: row.approval.request_key,
            source_method_id: sourceMethodId,
            destination_method_id: destinationMethodId,
            amount: new Prisma.Decimal(String(actual.payload.amount ?? "0")),
            commission: new Prisma.Decimal(String(actual.payload.commission ?? "0")),
            operation_reference: typeof actual.payload.operation_reference === "string" ? actual.payload.operation_reference.slice(0, 150) : null,
            executed_by: row.approval.requested_by ?? row.subject,
            approval_id: row.approval.id,
            status: "approved",
          },
        });
        result = { entity: "fund_transfers", id: transfer.id };
      } else if (actual.operation === "purchase_order.create") {
        const updatedOrder = await tx.purchase_orders.updateMany({ where: { id: row.approval.entity_id, status: "pending", receipt_confirmed: false }, data: { status: "approved", approved_by: row.subject, updated_at: new Date() } });
        if (updatedOrder.count !== 1) throw new Error("أمر الشراء غير موجود أو اتُّخذ فيه قرار مسبقًا.");
        const delegationId = typeof actual.payload.delegation_id === "string" ? actual.payload.delegation_id : null;
        if (delegationId) {
          const delegation = await tx.temporary_delegations.findFirst({
            where: {
              id: delegationId,
              delegate_id: row.approval.requested_by ?? undefined,
              status: "active",
              starts_at: { lte: new Date() },
              ends_at: { gt: new Date() },
              absence: { is: { status: "approved" } },
            },
          });
          if (!delegation) throw new Error("انتهى التفويض أو لم يعد الغياب معتمدًا.");
          await tx.temporary_actions.create({
            data: {
              delegation_id: delegationId,
              actor_id: row.approval.requested_by ?? row.subject,
              entity_type: "purchase_orders",
              entity_id: row.approval.entity_id,
              action: "purchase_order.approve",
              old_data: { status: "pending" },
              new_data: { status: "approved", approval_id: row.approval.id },
              status: "pending_review",
            },
          });
        }
        result = { entity: "purchase_orders", id: row.approval.entity_id };
      } else if (actual.operation === "customer_return.request") {
        const changed = await tx.customer_returns.updateMany({ where: { id: row.approval.entity_id, status: "pending", requested_by: { not: row.subject } }, data: { status: "approved", approved_by: row.subject, reviewed_by: row.subject, decided_at: new Date() } });
        if (changed.count !== 1) throw new Error("طلب الإرجاع غير موجود أو لا يمكن اعتماده.");
        result = { entity: "customer_returns", id: row.approval.entity_id };
      } else if (actual.operation === "receipt.correction") {
        const changed = await tx.receipt_corrections.updateMany({ where: { id: row.approval.entity_id, status: "pending", requested_by: { not: row.subject } }, data: { approved_by: row.subject, decided_at: new Date(), status: "approved" } });
        if (changed.count !== 1) throw new Error("طلب تصحيح الاستلام غير موجود أو لا يمكن اعتماده.");
        result = { entity: "receipt_corrections", id: row.approval.entity_id };
      } else if (actual.operation === "manager_absence.approve") {
        const absenceId = String(actual.payload.absence_id ?? "");
        const changed = await tx.manager_absences.updateMany({
          where: { id: absenceId, status: "pending", user_id: { not: row.subject } },
          data: { status: "approved", approved_by: row.subject },
        });
        if (changed.count !== 1) throw new Error("طلب الغياب غير موجود أو لا يمكن اعتماده.");
        result = { entity: "manager_absences", id: absenceId };
      } else if (actual.operation === "receipt.correction.execute") {
        const correctionId = String(actual.payload.correction_id ?? "");
        if (!correctionId) throw new Error("معرّف تصحيح الاستلام غير مسجل.");
        const correction = await tx.receipt_corrections.findUnique({ where: { id: correctionId } });
        if (!correction) throw new Error("تصحيح الاستلام غير موجود.");
        if (correction.status !== "approved" || correction.executed_at) throw new Error("التصحيح غير معتمد أو منفذ مسبقًا.");
        if (correction.requested_by === row.subject) throw new Error("لا ينفذ مقدم التصحيح اعتماده لنفسه.");

        const newData = correction.new_data && typeof correction.new_data === "object" && !Array.isArray(correction.new_data)
          ? correction.new_data as Record<string, unknown>
          : {};
        const inventoryId = correction.inventory_id ?? (typeof newData.inventory_id === "string" ? newData.inventory_id : null);
        const purchaseId = correction.purchase_id ?? (typeof newData.purchase_id === "string" ? newData.purchase_id : null);
        const quantityDelta = Number(newData.quantity_delta ?? 0);
        const effect = { purchase_id: purchaseId, inventory_id: inventoryId, quantity_delta: quantityDelta };

        if (purchaseId) {
          const purchase = await tx.purchases.findUnique({ where: { id: purchaseId } });
          if (!purchase) throw new Error("سجل الشراء المطلوب تصحيحه غير موجود.");
          const quantity = Number(newData.quantity);
          const unitPrice = Number(newData.unit_price);
          const batchNumber = typeof newData.batch_number === "string" ? newData.batch_number : undefined;
          const expiryDate = typeof newData.expiry_date === "string" && newData.expiry_date
            ? new Date(newData.expiry_date)
            : undefined;
          await tx.purchases.update({
            where: { id: purchaseId },
            data: {
              ...(Number.isSafeInteger(quantity) && quantity > 0 && Number.isFinite(unitPrice) ? { quantity, total_price: new Prisma.Decimal(unitPrice.toFixed(2)).mul(quantity) } : {}),
              ...(Number.isFinite(unitPrice) && unitPrice >= 0 ? { unit_price: new Prisma.Decimal(unitPrice.toFixed(2)) } : {}),
              ...(batchNumber !== undefined ? { batch_number: batchNumber } : {}),
              ...(expiryDate !== undefined && !Number.isNaN(expiryDate.getTime()) ? { expiry_date: expiryDate } : {}),
            },
          });
        }
        if (inventoryId && Number.isSafeInteger(quantityDelta) && quantityDelta !== 0) {
          const inventory = await tx.inventory.findUnique({ where: { id: inventoryId }, select: { quantity: true } });
          if (!inventory || inventory.quantity + quantityDelta < 0) throw new Error("التصحيح يتجاوز كمية الدفعة المتاحة.");
          await tx.inventory.update({
            where: { id: inventoryId },
            data: {
              quantity: { increment: quantityDelta },
              ...(typeof newData.selling_price === "number" ? { selling_price: new Prisma.Decimal(newData.selling_price.toFixed(2)) } : {}),
              ...(typeof newData.cost_price === "number" ? { cost_price: new Prisma.Decimal(newData.cost_price.toFixed(2)) } : {}),
              ...(typeof newData.batch_number === "string" ? { batch_number: newData.batch_number } : {}),
              ...(typeof newData.location === "string" ? { location: newData.location } : {}),
              last_updated: new Date(),
            },
          });
        }
        await tx.receipt_corrections.update({
          where: { id: correctionId },
          data: {
            status: "executed",
            executed_by: row.subject,
            executed_at: new Date(),
            inventory_effect: effect as Prisma.InputJsonObject,
            approval_id: row.approval.id,
          },
        });
        await tx.audit_log.create({
          data: {
            user_id: row.subject,
            action: "receipt.correction.executed",
            table_name: "receipt_corrections",
            record_id: correctionId,
            old_data: correction.old_data as Prisma.InputJsonObject,
            new_data: correction.new_data as Prisma.InputJsonObject,
          },
        });
        result = { entity: "receipt_corrections", id: correctionId };
      } else if (actual.operation === "customer_return.execute") {
        const returnId = String(actual.payload.return_id ?? "");
        const disposition = String(actual.payload.disposition ?? "");
        const refundAmount = Number(actual.payload.refund_amount ?? 0);
        const refundMethod = String(actual.payload.refund_method ?? "");
        if (!returnId || !["restock", "quarantine", "waste"].includes(disposition) ||
            !Number.isFinite(refundAmount) || refundAmount < 0 || !refundMethod) {
          throw new Error("بيانات تنفيذ إرجاع العميل غير صالحة.");
        }
        const returned = await tx.customer_returns.findUnique({ where: { id: returnId } });
        if (!returned) throw new Error("طلب الإرجاع غير موجود.");
        if (returned.status !== "approved" || returned.executed_at) throw new Error("الإرجاع غير معتمد أو منفذ مسبقًا.");
        if (returned.requested_by === row.subject) throw new Error("لا ينفذ مقدم الإرجاع اعتماده لنفسه.");

        if (disposition === "restock") {
          const saleItem = await tx.sale_items.findUnique({ where: { id: returned.sale_item_id }, select: { inventory_id: true } });
          if (!saleItem) throw new Error("صنف فاتورة الإرجاع غير موجود.");
          await tx.inventory.update({
            where: { id: saleItem.inventory_id },
            data: { quantity: { increment: returned.quantity }, last_updated: new Date() },
          });
        }
        await tx.customer_returns.update({
          where: { id: returnId },
          data: {
            disposition,
            refund_amount: new Prisma.Decimal(refundAmount.toFixed(2)),
            refund_method: refundMethod,
            refund_reference: typeof actual.payload.refund_reference === "string" ? actual.payload.refund_reference : null,
            status: "executed",
            reviewed_by: row.subject,
            approved_by: returned.approved_by ?? row.subject,
            executed_at: new Date(),
            approval_id: row.approval.id,
          },
        });
        await tx.audit_log.create({
          data: {
            user_id: row.subject,
            action: "customer_return.executed",
            table_name: "customer_returns",
            record_id: returnId,
            old_data: { status: returned.status, disposition: returned.disposition, refund_amount: returned.refund_amount.toFixed(2) },
            new_data: { status: "executed", disposition, refund_amount: refundAmount, refund_method: refundMethod },
          },
        });
        result = { entity: "customer_returns", id: returnId };
      } else if (actual.operation === "supplier_return.execute") {
        const inventoryId = typeof actual.payload.inventory_id === "string" ? actual.payload.inventory_id : null;
        const quantity = Number(actual.payload.quantity);
        if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("كمية إرجاع الشركة غير صالحة.");
        if (inventoryId) {
          const batch = await tx.inventory.findUnique({ where: { id: inventoryId }, select: { quantity: true } });
          if (!batch || batch.quantity < quantity) throw new Error("دفعة المخزون غير كافية للإرجاع.");
          await tx.inventory.update({ where: { id: inventoryId }, data: { quantity: { decrement: quantity }, last_updated: new Date() } });
        }
        await tx.supplier_returns.update({
          where: { id: row.approval.entity_id },
          data: { status: "sent", approved_by: row.subject, approval_id: row.approval.id, decided_at: new Date() },
        });
        result = { entity: "supplier_returns", id: row.approval.entity_id };
      } else if (actual.operation === "sale.discount") {
        // لا تعديل هنا: الكاشير يكمل البيع، ومسار المبيعات يتحقق من الاعتماد ويستخدمه مرة واحدة.
        result = { entity: "approvals", id: row.approval.id };
      } else if (actual.operation === "inventory.adjust") {
        const medicineId = String(actual.payload.medicine_id ?? "");
        const inventoryId = typeof actual.payload.inventory_id === "string" ? actual.payload.inventory_id : null;
        const variance = Number(actual.payload.variance);
        if (!medicineId || !Number.isSafeInteger(variance)) throw new Error("بيانات فرق الجرد غير صالحة.");
        if (inventoryId) {
          if (variance < 0) {
            const batch = await tx.inventory.findUnique({ where: { id: inventoryId }, select: { quantity: true } });
            if (!batch || batch.quantity + variance < 0) throw new Error("فرق الجرد يتجاوز الكمية المتاحة.");
          }
          await tx.inventory.update({ where: { id: inventoryId }, data: { quantity: { increment: variance }, last_updated: new Date() } });
        } else if (variance > 0) {
          throw new Error("إضافة مخزون جماعية تتطلب دفعة أو موافقة مستقلة.");
        } else {
          const medicineInventory = await tx.inventory.findMany({
            where: { medicine_id: medicineId, quantity: { gt: 0 } },
            orderBy: [{ expiry_date: "asc" }, { last_updated: "asc" }],
          });
          let remaining = Math.abs(variance);
          for (const batch of medicineInventory) {
            if (remaining <= 0) break;
            const decrement = Math.min(batch.quantity, remaining);
            await tx.inventory.update({ where: { id: batch.id }, data: { quantity: { decrement }, last_updated: new Date() } });
            remaining -= decrement;
          }
          if (remaining > 0) throw new Error("فرق الجرد يتجاوز الكمية المتاحة.");
        }
        await tx.stock_counts.update({
          where: { id: row.approval.entity_id },
          data: { status: "approved", approval_id: row.approval.id },
        });
        await tx.audit_log.create({
          data: { user_id: row.subject, action: "inventory.adjust.executed", table_name: "stock_counts", record_id: row.approval.entity_id, new_data: { variance, inventory_id: inventoryId, medicine_id: medicineId } },
        });
        result = { entity: "stock_counts", id: row.approval.entity_id };
      } else {
        throw new Error("الإجراء المعتمد غير مدعوم للتنفيذ.");
      }
      await tx.execution_permits.update({ where: { id: row.id }, data: { status: "consumed" } });
      const receipt = await addReceipt(tx, { permitId, outcome: "success", result });
      await tx.approvals.update({ where: { id: row.approval_id }, data: { decision_data: { ...decisionData, execution_status: "executed", result, receipt_id: receipt.receipt_id } as Prisma.InputJsonObject } });
      const requestData = row.approval.request_data && typeof row.approval.request_data === "object" && !Array.isArray(row.approval.request_data) ? row.approval.request_data as Record<string, unknown> : {};
      if (typeof requestData.sourceIntakeId === "string") await tx.intake_records.updateMany({ where: { id: requestData.sourceIntakeId }, data: { status: "approved", reviewed_by: row.subject, reviewed_at: new Date() } });
      await tx.audit_log.create({ data: { user_id: row.subject, action: "ai.proposal.executed", table_name: result.entity, record_id: result.id, new_data: { permit_id: permitId, approval_id: row.approval_id, digest: permit.digest, result, receipt_id: receipt.receipt_id } } });
      await appendSecurityEvent(tx, { chainId: row.approval.entity_id, invocationId: permitId, eventType: "pep_execution_succeeded", actorId: row.subject, payload: { approval_id: row.approval_id, permit_id: permitId, digest: permit.digest, result, receipt_id: receipt.receipt_id } });
      return { permit_id: permitId, status: "executed", receipt };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "فشل التنفيذ المحكوم.";
    await recordFailure(permitId, message, "not_attempted").catch(() => null);
    return { permit_id: permitId, status: "rejected", error: message };
  }
}

export async function runPepQueue() {
  const now = new Date();
  await prisma.execution_permits.updateMany({ where: { status: "issued", expires_at: { lte: now } }, data: { status: "expired" } });
  const pending = await prisma.execution_permits.findMany({ where: { status: "issued", expires_at: { gt: now } }, orderBy: { issued_at: "asc" }, take: 20, select: { permit_id: true } });
  const results = [];
  for (const permit of pending) results.push(await executeOne(permit.permit_id));
  return { processed: results.length, results };
}

export async function getVerifiedReceipt(receiptId: string) {
  const row = await prisma.execution_receipts.findUnique({ where: { id: receiptId }, include: { permit: true } });
  if (!row) return null;
  const payload = { receipt_id: row.id, permit_id: row.permit_id, outcome: row.outcome, executed_at: row.executed_at.toISOString(), result: row.result };
  const verified = verifyHashChainReceipt(payload, row.previous_hash, row.current_hash, row.signature);
  return { receipt_id: row.id, permit_id: row.permit_id, verified, outcome: row.outcome, executed_at: row.executed_at, result: row.result, chain: { prev_hash: row.previous_hash, current_hash: row.current_hash, anchored_at: row.anchored_at }, signatures: [{ signer: "executor_sink", alg: "ed25519" }, { signer: "pdp_gateway", alg: "ed25519", permit_signature_valid: verifyPermit(asPermit(row.permit)) }] };
}