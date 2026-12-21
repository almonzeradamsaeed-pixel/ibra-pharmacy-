import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const [userCount, logCount, pendingCount, recentLogs] = await Promise.all([
      prisma.users.count(),
      prisma.ai_logs.count(),
      prisma.approvals.count({ where: { status: "pending" } }),
      prisma.ai_logs.findMany({ take: 10, orderBy: { created_at: "desc" } }),
    ]);
    return NextResponse.json({
      success: true,
      stats: { totalUsers: userCount, totalLogs: logCount, pendingApprovals: pendingCount },
      logs: recentLogs,
    });
  } catch {
    return NextResponse.json({ success: false, error: "تعذر قراءة لوحة النظام." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("action" in body) || typeof body.action !== "string") {
    return NextResponse.json({ success: false, error: "الطلب غير صالح." }, { status: 400 });
  }
  return NextResponse.json({
    success: true,
    status: "received",
    action: body.action,
    message: "أي تغيير فعلي يحتاج اقتراحًا وموافقة مسؤول.",
  }, { status: 202 });
}
