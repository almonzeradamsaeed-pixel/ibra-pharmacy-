import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";


function sameSecret(received: string | null, expected: string) {
  if (!received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !sameSecret(request.headers.get("x-telegram-bot-api-secret-token"), secret)) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }
  try {
    if (Number(request.headers.get("content-length") ?? 0) > 1_000_000) {
      return NextResponse.json({ error: "الرسالة كبيرة جدًا." }, { status: 413 });
    }
    const update = await request.json();
    const message = update?.message ?? update?.edited_message ?? update?.channel_post;
    const content = typeof message?.text === "string"
      ? message.text
      : typeof message?.caption === "string"
        ? message.caption
        : message ? "رسالة تحتوي مرفقًا؛ أدخل التفاصيل يدويًا." : "";
    if (!content || content.length > 6000) return NextResponse.json({ ok: true });

    const externalId = `${update.update_id ?? "update"}:${message.message_id ?? "message"}`.slice(0, 150);
    await prisma.intake_records.upsert({
      where: { channel_external_id: { channel: "telegram", external_id: externalId } },
      create: { channel: "telegram", external_id: externalId, content, status: "pending" },
      update: {},
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "تعذر حفظ الرسالة." }, { status: 400 });
  }
}

