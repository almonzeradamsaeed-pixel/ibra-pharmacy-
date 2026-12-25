import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const current = await getCurrentUser();
  if (!current) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  // غير المديرين يحتاجون أسماء الزملاء (تسليم الوردية) دون أسماء الدخول وسجل الدخول.
  const manager = can(current.role, "team.manage");
  const [users, branches, roles] = await Promise.all([
    prisma.users.findMany({
      orderBy: { full_name: "asc" },
      select: {
        id: true, username: true, full_name: true, role: true, is_active: true, last_login: true,
        user_branches: { select: { branch_id: true, is_primary: true } },
      },
      take: 200,
    }),
    prisma.branches.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { user_branches: true } } },
      take: 100,
    }),
    prisma.roles.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, description: true } }),
  ]);
  return NextResponse.json({ users: manager ? users : users.map((u) => ({ ...u, username: "", last_login: null })), branches, roles, currentUserId: current.id, canManageUsers: can(current.role, "system.manage") });
}
