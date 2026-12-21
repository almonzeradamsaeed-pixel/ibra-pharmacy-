$ErrorActionPreference = "Stop"

Write-Host "Creating lib/prisma.ts (singleton client)..."
New-Item -ItemType Directory -Force -Path "lib" | Out-Null

@'
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = global as unknown as { prisma?: PrismaClient };

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });

export const prisma =
  globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
'@ | Set-Content -Path "lib/prisma.ts" -Encoding utf8

Write-Host "Updating app/api/pharmadol/route.ts..."
New-Item -ItemType Directory -Force -Path "app/api/pharmadol" | Out-Null

@'
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// دالة جلب البيانات للواجهة (Dashboard)
export async function GET() {
  try {
    const userCount = await prisma.users.count();
    const logsCount = await prisma.ai_logs.count();

    const recentLogs = await prisma.ai_logs.findMany({
      take: 5,
      orderBy: { created_at: "desc" },
    });

    return NextResponse.json({
      success: true,
      stats: { totalUsers: userCount, totalLogs: logsCount },
      logs: recentLogs,
    });
  } catch (error) {
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 });
  }
}

// دالة المحاكاة / الاتصال بالذكاء الاصطناعي
export async function POST(request: NextRequest) {
  const startTime = Date.now();

  try {
    // حماية بسيطة من تكرار الطلب: لو نفس المفتاح اتبعت قبل كده، رجّع نفس السجل القديم
    const idempotencyKey = request.headers.get("x-idempotency-key");
    if (idempotencyKey) {
      const existing = await prisma.ai_logs.findFirst({
        where: { input_summary: `idempotency:${idempotencyKey}` },
      });
      if (existing) {
        return NextResponse.json({ success: true, log: existing, deduped: true });
      }
    }

    const apiKey = process.env.DEEPSEEK_API_KEY;
    let aiReply = "";
    let agentName = "";

    if (apiKey && apiKey !== "") {
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "deepseek-chat",
          messages: [{ role: "user", content: "اقترح ميزة برمجية واحدة لنظام صيدلية." }],
        }),
      });

      if (!response.ok) {
        throw new Error(`DeepSeek API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();

      if (data?.error) {
        throw new Error(data.error.message ?? "Unknown DeepSeek error");
      }

      const content = data?.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("DeepSeek returned no content");
      }

      aiReply = content;
      agentName = "DeepSeek (Real)";
    } else {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      aiReply = "تحليل: لاحظت زيادة في سجلات الأخطاء. أقترح مراجعة إعدادات الاتصال بقاعدة البيانات.";
      agentName = "DeepSeek (Mock)";
    }

    const newLog = await prisma.ai_logs.create({
      data: {
        agent_name: agentName,
        task_type: "System Analysis",
        input_summary: idempotencyKey ? `idempotency:${idempotencyKey}` : "تحليل أداء النظام",
        output_data: { reply: aiReply },
        status: "success",
        execution_time_ms: Date.now() - startTime,
      },
    });

    return NextResponse.json({ success: true, log: newLog });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// دالة تحديث حالة سجل موجود (لاختبار عمليات الـ UPDATE على القاعدة)
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, status } = body;

    if (!id || !status) {
      return NextResponse.json(
        { success: false, error: "id و status مطلوبين" },
        { status: 400 }
      );
    }

    const updated = await prisma.ai_logs.update({
      where: { id },
      data: { status },
    });

    return NextResponse.json({ success: true, log: updated });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
'@ | Set-Content -Path "app/api/pharmadol/route.ts" -Encoding utf8

Write-Host "Done. Restart the dev server:"
Write-Host "   npm run dev"
