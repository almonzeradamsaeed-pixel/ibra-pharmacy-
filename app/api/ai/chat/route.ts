import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { callAI, hasConfiguredAiProviders, SYSTEM_ROOM_PROMPT } from "@/lib/ai";
import { normalizeRole } from "@/lib/role-policy";

const ROOM_KEY = "system-room";

async function getRoom(userId: string) {
  const existing = await prisma.ai_conversations.findUnique({ where: { room_key: ROOM_KEY } });
  if (existing) return existing;
  try {
    return await prisma.ai_conversations.create({
      data: { room_key: ROOM_KEY, title: "غرفة نقاش النظام", topic_scope: "system-only", created_by: userId },
    });
  } catch {
    const raced = await prisma.ai_conversations.findUnique({ where: { room_key: ROOM_KEY } });
    if (!raced) throw new Error("Could not create AI room.");
    return raced;
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (normalizeRole(user.role) !== "system_admin") return NextResponse.json({ error: "هذه الصفحة للمدير العام حصراً." }, { status: 403 });

  try {
    const room = await getRoom(user.id);
    const messages = await prisma.ai_messages.findMany({
      where: { conversation_id: room.id },
      orderBy: { created_at: "desc" },
      take: 60,
    });
    return NextResponse.json({ roomId: room.id, messages: messages.reverse(), configured: hasConfiguredAiProviders() });
  } catch {
    return NextResponse.json({ error: "تعذر تحميل غرفة النقاش." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (normalizeRole(user.role) !== "system_admin") return NextResponse.json({ error: "هذه الصفحة للمدير العام حصراً." }, { status: 403 });

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "صيغة الطلب غير صحيحة." }, { status: 400 });
  }
  const content = body && typeof body === "object" && "content" in body && typeof body.content === "string"
    ? body.content.trim()
    : "";
  if (!content || content.length > 4000) {
    return NextResponse.json({ error: "اكتب رسالة من 1 إلى 4000 حرف." }, { status: 400 });
  }
  if (!hasConfiguredAiProviders()) {
    return NextResponse.json({ error: "أضف DEEPSEEK_API_KEY لتفعيل المساعد." }, { status: 503 });
  }

  const started = Date.now();
  try {
    const room = await getRoom(user.id);
    await prisma.ai_messages.create({
      data: { conversation_id: room.id, author_type: "user", user_id: user.id, content, message_type: "discussion" },
    });
    const history = await prisma.ai_messages.findMany({
      where: { conversation_id: room.id },
      orderBy: { created_at: "desc" },
      take: 12,
    });
    const response = await callAI([
      { role: "system", content: SYSTEM_ROOM_PROMPT },
      ...history.reverse().map((message) => ({
        role: (message.author_type === "assistant" ? "assistant" : "user") as "assistant" | "user",
        content: message.content,
      })),
    ], 1200, request.headers.get("x-ai-provider"));
    const assistantMessage = await prisma.ai_messages.create({
      data: { conversation_id: room.id, author_type: "assistant", content: response, message_type: "discussion" },
    });
    await prisma.ai_conversations.update({ where: { id: room.id }, data: { updated_at: new Date() } });
    await prisma.ai_logs.create({
      data: {
        agent_name: "DeepSeek",
        task_type: "system_discussion",
        input_summary: content.slice(0, 500),
        output_data: { reply: response },
        status: "success",
        execution_time_ms: Date.now() - started,
      },
    });
    return NextResponse.json({ message: assistantMessage });
  } catch {
    await prisma.ai_logs.create({
      data: {
        agent_name: "DeepSeek",
        task_type: "system_discussion",
        input_summary: content.slice(0, 500),
        status: "error",
        error_message: "AI provider unavailable",
        execution_time_ms: Date.now() - started,
      },
    }).catch(() => undefined);
    return NextResponse.json({ error: "تعذر الحصول على رد من المساعد. احتفظنا برسالتك في الغرفة." }, { status: 502 });
  }
}


