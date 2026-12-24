import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { SESSION_COOKIE } from "@/lib/auth";

/** يلغي كل جلسات المستخدم على جميع الأجهزة. */
export async function POST() {
  const user = await getCurrentUser({ allowUnverified: true });
  if (user) await prisma.users.update({ where: { id: user.id }, data: { token_version: { increment: 1 } } });
  (await cookies()).delete(SESSION_COOKIE);
  return NextResponse.json({ success: true });
}
