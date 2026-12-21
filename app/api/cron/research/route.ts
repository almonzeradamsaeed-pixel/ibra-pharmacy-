import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { performResearch } from "@/lib/research";

export const maxDuration = 60;

function authorized(header: string | null, secret: string) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header ?? "");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }
  const due = await prisma.research_topics.findMany({
    where: { is_active: true, next_run_at: { lte: new Date() } },
    orderBy: { next_run_at: "asc" },
    take: 3,
  });
  const results = await Promise.all(due.map(async (topic) => {
    try {
      const run = await performResearch(topic);
      return { topicId: topic.id, status: run.status };
    } catch {
      return { topicId: topic.id, status: "error" };
    }
  }));
  return NextResponse.json({ processed: results.length, results });
}


