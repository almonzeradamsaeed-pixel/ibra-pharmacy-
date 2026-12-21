import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type WhatsAppMessage = {
  id?: unknown;
  text?: { body?: unknown };
  image?: { caption?: unknown };
};
type WhatsAppPayload = {
  entry?: Array<{
    changes?: Array<{
      value?: { messages?: WhatsAppMessage[] };
    }>;
  }>;
};

function validSignature(raw: string, signature: string | null, secret: string) {
  if (!signature) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && token && token === process.env.WHATSAPP_VERIFY_TOKEN && challenge) {
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "تعذر التحقق من webhook." }, { status: 403 });
}

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook غير مهيأ." }, { status: 503 });
  if (Number(request.headers.get("content-length") ?? 0) > 1_000_000) {
    return NextResponse.json({ error: "الرسالة كبيرة جدًا." }, { status: 413 });
  }

  const raw = await request.text();
  if (!validSignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json({ error: "توقيع webhook غير صالح." }, { status: 401 });
  }
  try {
    const payload = JSON.parse(raw) as WhatsAppPayload;
    const messages = (payload.entry ?? []).flatMap((entry) => entry.changes ?? [])
      .flatMap((change) => change.value?.messages ?? []);
    for (const message of messages.slice(0, 50)) {
      const content = typeof message?.text?.body === "string"
        ? message.text.body
        : typeof message?.image?.caption === "string"
          ? message.image.caption
          : "رسالة تحتوي مرفقًا؛ أدخل التفاصيل يدويًا.";
      if (!message?.id || content.length > 6000) continue;
      await prisma.intake_records.upsert({
        where: { channel_external_id: { channel: "whatsapp", external_id: String(message.id).slice(0, 150) } },
        create: { channel: "whatsapp", external_id: String(message.id).slice(0, 150), content, status: "pending" },
        update: {},
      });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "تعذر معالجة webhook." }, { status: 400 });
  }
}

