import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { performResearch } from "@/lib/research";

export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "البحث الدوري لمدير النظام فقط." }, { status: 403 });
  const { id } = await context.params;
  const topic = await prisma.research_topics.findUnique({ where: { id } });
  if (!topic) return NextResponse.json({ error: "موضوع البحث غير موجود." }, { status: 404 });
  try {
    const run = await performResearch(topic, request.headers.get("x-ai-provider"));
    return NextResponse.json({ run });
  } catch {
    return NextResponse.json({ error: "تعذر إكمال البحث. تحقق من مفاتيح البحث والذكاء الاصطناعي." }, { status: 502 });
  }
}
