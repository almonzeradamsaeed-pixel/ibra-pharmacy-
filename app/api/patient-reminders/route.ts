import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const consents = await prisma.patient_reminder_consent.findMany({ orderBy: { created_at: "desc" }, take: 300 });
    return NextResponse.json({ consents });
  } catch {
    return NextResponse.json({ consents: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const patientKey = typeof body.patient_key === "string" ? body.patient_key.trim().slice(0, 100) : "";
    const channel = typeof body.channel === "string" ? body.channel.trim().toLowerCase() : "";
    const contactRef = typeof body.contact_ref === "string" ? body.contact_ref.trim().slice(0, 200) : "";
    if (!patientKey || !["sms", "whatsapp", "phone"].includes(channel) || !contactRef) {
      return NextResponse.json({ error: "بيانات موافقة التذكير غير صالحة." }, { status: 400 });
    }
    const consent = await prisma.patient_reminder_consent.upsert({
      where: { patient_key_channel: { patient_key: patientKey, channel } },
      update: { consented: true, consented_at: new Date(), revoked_at: null, contact_ref: contactRef },
      create: { patient_key: patientKey, channel, contact_ref: contactRef, consented: true, consented_at: new Date() },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "patient_reminder.consent", table_name: "patient_reminder_consent", record_id: consent.id, new_data: { patient_key: patientKey, channel, consented: true } } });
    return NextResponse.json({ consent }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "تعذر تسجيل موافقة التذكير." }, { status: 400 });
  }
}
