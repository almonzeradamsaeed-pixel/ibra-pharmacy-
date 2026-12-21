import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";

export async function GET() {
  if (!await getCurrentUser()) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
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
  return NextResponse.json({ users, branches, roles });
}
