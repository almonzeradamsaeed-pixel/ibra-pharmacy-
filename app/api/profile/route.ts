import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });

  try {
    const body: unknown = await request.json();
    const name = body && typeof body === "object" && "fullName" in body && typeof body.fullName === "string"
      ? body.fullName.trim()
      : "";
    if (!name || name.length > 100) {
      return NextResponse.json({ error: "أدخل اسمًا من حرف واحد إلى 100 حرف." }, { status: 400 });
    }

    await prisma.users.update({ where: { id: user.id }, data: { full_name: name, updated_at: new Date() } });
    await prisma.audit_log.create({
      data: {
        user_id: user.id,
        action: "profile.update",
        table_name: "users",
        record_id: user.id,
        old_data: { full_name: user.full_name },
        new_data: { full_name: name },
      },
    });
    return NextResponse.json({ user: { id: user.id, username: user.username, fullName: name, role: user.role } });
  } catch {
    return NextResponse.json({ error: "تعذر حفظ الملف الشخصي." }, { status: 500 });
  }
}
