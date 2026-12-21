import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runPepQueue } from "@/lib/pep";
import { escalateOverdueApprovals } from "@/lib/approval-escalation";

export const maxDuration = 60;
function authorized(header: string | null, secret: string) {
  const expected = Buffer.from(`Bearer ${secret}`), received = Buffer.from(header ?? "");
  return expected.length === received.length && timingSafeEqual(expected, received);
}
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorized(request.headers.get("authorization"), secret)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const [approvals, execution] = await Promise.all([escalateOverdueApprovals(), runPepQueue()]);
    return NextResponse.json({ approvals, execution });
  }
  catch { return NextResponse.json({ error: "تعذر تشغيل حوض التنفيذ." }, { status: 500 }); }
}