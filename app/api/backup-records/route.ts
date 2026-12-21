import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (normalizeRole(user.role) !== "system_admin") return NextResponse.json({ error: "سجلات النسخ الاحتياطي للمدير العام فقط." }, { status: 403 });
  try {
    const records = await prisma.backup_records.findMany({ orderBy: { created_at: "desc" }, take: 300 });
    return NextResponse.json({ records });
  } catch {
    return NextResponse.json({ records: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (normalizeRole(user.role) !== "system_admin") return NextResponse.json({ error: "سجلات النسخ الاحتياطي للمدير العام فقط." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const backupType = typeof body.backup_type === "string" ? body.backup_type.slice(0, 20) : "";
    if (!["daily", "manual", "restore-test"].includes(backupType)) return NextResponse.json({ error: "نوع النسخ غير صالح." }, { status: 400 });
    const record = await prisma.backup_records.create({
      data: {
        backup_type: backupType,
        status: typeof body.status === "string" ? body.status.slice(0, 20) : "completed",
        location: typeof body.location === "string" ? body.location.slice(0, 1000) : null,
        checksum: typeof body.checksum === "string" ? body.checksum.slice(0, 128) : null,
        restore_tested: body.restore_tested === true,
        restored_at: body.restore_tested === true ? new Date() : null,
      },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "backup.recorded", table_name: "backup_records", record_id: record.id, new_data: { backup_type: backupType, restore_tested: record.restore_tested } } });
    return NextResponse.json({ record }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "تعذر تسجيل النسخة الاحتياطية." }, { status: 400 });
  }
}
