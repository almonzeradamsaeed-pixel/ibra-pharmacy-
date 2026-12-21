import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  try {
    const methods = await prisma.payment_methods.findMany({
      orderBy: [{ sort_order: "asc" }, { name: "asc" }],
    });
    return NextResponse.json({ methods });
  } catch {
    return NextResponse.json({ methods: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "payment.manage")) return NextResponse.json({ error: "إدارة وسائل الدفع للمدير فقط." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const code = typeof body.code === "string" ? body.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30) : "";
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
    const operationReference = body.operation_reference === true;
    const sortOrder = Number.isSafeInteger(Number(body.sort_order)) ? Number(body.sort_order) : 100;
    if (!code || !name) return NextResponse.json({ error: "أدخل رمز الوسيلة واسمها." }, { status: 400 });
    const method = await prisma.payment_methods.create({
      data: { code, name, operation_reference: operationReference, sort_order: Math.max(0, sortOrder), is_active: true },
    });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "payment_method.created", table_name: "payment_methods", record_id: method.id, new_data: { code, name, operation_reference: operationReference } },
    });
    return NextResponse.json({ method }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "تعذر حفظ الوسيلة أو أن رمزها مستخدم." }, { status: 409 });
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "payment.manage")) return NextResponse.json({ error: "إدارة وسائل الدفع للمدير فقط." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "معرف الوسيلة مطلوب." }, { status: 400 });
    const data: Record<string, unknown> = {};
    if (typeof body.name === "string") data.name = body.name.trim().slice(0, 100);
    if (typeof body.operation_reference === "boolean") data.operation_reference = body.operation_reference;
    if (typeof body.is_active === "boolean") data.is_active = body.is_active;
    const method = await prisma.payment_methods.update({ where: { id }, data });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "payment_method.updated", table_name: "payment_methods", record_id: method.id, new_data: data as Prisma.InputJsonObject },
    });
    return NextResponse.json({ method });
  } catch {
    return NextResponse.json({ error: "تعذر تحديث الوسيلة." }, { status: 400 });
  }
}
