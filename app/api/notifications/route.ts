import { NextResponse } from "next/server";
import { canApprove, getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });

  const isAdmin = normalizeRole(user.role) === "system_admin";
  const [approvals, intake] = await Promise.all([
    canApprove(user.role) ? prisma.approvals.count({ where: { status: "pending" } }) : Promise.resolve(0),
    isAdmin
      ? prisma.intake_records.count({ where: { status: { in: ["pending", "needs_review"] } } })
      : Promise.resolve(0),
  ]);
  return NextResponse.json({
    items: [
      ...(approvals ? [{ id: "approvals", label: "قرارات تنتظر اعتمادك", count: approvals, section: "approvals" }] : []),
      ...(intake ? [{ id: "intake", label: "مدخلات تنتظر المراجعة", count: intake, section: "ai" }] : []),
    ],
  });
}
