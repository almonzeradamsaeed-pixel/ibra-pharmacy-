import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasConfiguredAiProviders } from "@/lib/ai";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "موضوعات البحث وإعداداتها لمدير النظام فقط." }, { status: 403 });
  const topics = await prisma.research_topics.findMany({
    orderBy: { created_at: "desc" },
    include: { runs: { orderBy: { created_at: "desc" }, take: 3 } },
  });
  return NextResponse.json({ topics, configured: Boolean(process.env.TAVILY_API_KEY && hasConfiguredAiProviders()) });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "موضوعات البحث وإعداداتها لمدير النظام فقط." }, { status: 403 });
  try {
    const body: unknown = await request.json();
    const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const title = typeof record.title === "string" ? record.title.trim() : "";
    const query = typeof record.query === "string" ? record.query.trim() : "";
    const cadence = Number(record.cadence_hours ?? 24);
    if (!title || title.length > 250 || !query || query.length > 500 ||
        !Number.isInteger(cadence) || cadence < 6 || cadence > 168) {
      return NextResponse.json({ error: "أدخل موضوعًا وعبارة بحث، وفاصلًا بين 6 و168 ساعة." }, { status: 400 });
    }
    const topic = await prisma.research_topics.create({
      data: { title, query, cadence_hours: cadence, created_by: user.id, next_run_at: new Date() },
    });
    return NextResponse.json({ topic }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "تعذر حفظ موضوع البحث." }, { status: 400 });
  }
}
