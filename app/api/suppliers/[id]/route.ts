import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { supplierDetails, type SupplierDetails } from "@/lib/supplier-fields";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id } = await context.params;
  try {
    const body = await request.json() as Record<string, unknown>;
    const data: { name?: string; phone?: string | null; email?: string | null; address?: string | null; is_active?: boolean } & SupplierDetails = {};
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 150);
    if ("phone" in body) data.phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 30) || null : null;
    if ("email" in body) data.email = typeof body.email === "string" ? body.email.trim().slice(0, 100) || null : null;
    if ("address" in body) data.address = typeof body.address === "string" ? body.address.trim() || null : null;
    if (typeof body.is_active === "boolean") data.is_active = body.is_active;
    const details = supplierDetails(body);
    if ("error" in details) return NextResponse.json({ error: details.error }, { status: 400 });
    Object.assign(data, details.data);
    if (!Object.keys(data).length) return NextResponse.json({ error: "لا توجد تغييرات صالحة." }, { status: 400 });
    const supplier = await prisma.suppliers.update({ where: { id }, data: { ...data, updated_at: new Date() } });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "supplier.update", table_name: "suppliers", record_id: id, new_data: data },
    });
    return NextResponse.json({ supplier });
  } catch {
    return NextResponse.json({ error: "تعذر تحديث المورد." }, { status: 400 });
  }
}
