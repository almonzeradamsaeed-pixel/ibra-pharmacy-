import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { passwordProblem } from "@/lib/password-policy";
import { isSameOrigin } from "@/lib/request-security";

const ROLES = ["employee", "cashier", "pharmacist", "branch_manager", "system_admin"];

async function authorize(request: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "system.manage") || !isSameOrigin(request)) return null;
  return user;
}

/** إنشاء مستخدم. */
export async function POST(request: Request) {
  const admin = await authorize(request);
  if (!admin) return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const role = typeof body.role === "string" ? body.role : "";
    if (!/^[A-Za-z0-9._-]{3,50}$/.test(username) || !fullName || fullName.length > 100 || !ROLES.includes(role)) {
      return NextResponse.json({ error: "بيانات المستخدم غير صالحة." }, { status: 400 });
    }
    const problem = passwordProblem(body.password, username);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    // بلا عضوية فرع لا يستطيع الموظف البيع ولا استلام وردية.
    const branchId = typeof body.branchId === "string" ? body.branchId : "";
    if (branchId && !await prisma.branches.findUnique({ where: { id: branchId }, select: { id: true } })) {
      return NextResponse.json({ error: "الفرع غير موجود." }, { status: 400 });
    }
    const created = await prisma.users.create({
      data: { username, full_name: fullName, role, password_hash: await bcrypt.hash(body.password as string, 12), ...(branchId ? { user_branches: { create: { branch_id: branchId, is_primary: true } } } : {}) },
      select: { id: true, username: true, role: true },
    });
    await prisma.audit_log.create({ data: { user_id: admin.id, action: "security.user_created", table_name: "users", record_id: created.id, new_data: { username, role } } });
    return NextResponse.json({ user: created }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "تعذر إنشاء المستخدم (قد يكون الاسم مستخدمًا)." }, { status: 409 });
  }
}

/** إعادة تعيين كلمة المرور أو MFA، أو إيقاف الحساب. كل تغيير يلغي جلسات صاحبه. */
export async function PATCH(request: Request) {
  const admin = await authorize(request);
  if (!admin) return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const target = id && id !== admin.id ? await prisma.users.findUnique({ where: { id }, select: { username: true } }) : null;
    if (!target) return NextResponse.json({ error: "المستخدم غير موجود، أو هو حسابك أنت." }, { status: 400 });
    let passwordHash: string | undefined;
    if (body.password !== undefined) {
      const problem = passwordProblem(body.password, target.username);
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      passwordHash = await bcrypt.hash(body.password as string, 12);
    }
    const isActive = typeof body.isActive === "boolean" ? body.isActive : undefined;
    const resetMfa = body.resetMfa === true;
    if (!passwordHash && isActive === undefined && !resetMfa) return NextResponse.json({ error: "لا يوجد تغيير." }, { status: 400 });
    await prisma.$transaction(async (tx) => {
      await tx.users.update({ where: { id }, data: {
        password_hash: passwordHash, is_active: isActive, token_version: { increment: 1 }, updated_at: new Date(),
        ...(resetMfa ? { mfa_enabled: false, mfa_secret: null, mfa_pending_secret: null, totp_last_step: null } : {}),
      } });
      if (resetMfa) await tx.mfa_recovery_codes.deleteMany({ where: { user_id: id } });
      await tx.audit_log.create({ data: { user_id: admin.id, action: "security.user_updated", table_name: "users", record_id: id, new_data: { passwordReset: !!passwordHash, resetMfa, isActive: isActive ?? null } } });
    });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "تعذر تحديث المستخدم." }, { status: 500 });
  }
}
