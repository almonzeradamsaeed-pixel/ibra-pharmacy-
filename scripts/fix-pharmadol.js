const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const route = [
  'import { NextResponse } from "next/server";',
  'import { prisma } from "@/lib/prisma";',
  'import { getCurrentUser } from "@/lib/current-user";',
  "",
  "async function optionalModelCount(modelName: string, query: object) {",
  "  const delegate = Reflect.get(prisma, modelName) as",
  "    | { count?: (args: object) => Promise<number> }",
  "    | undefined;",
  "  if (typeof delegate?.count !== \"function\") return 0;",
  "  try {",
  "    return await delegate.count(query);",
  "  } catch {",
  "    return 0;",
  "  }",
  "}",
  "",
  "export async function GET() {",
  "  const user = await getCurrentUser();",
  '  if (!user) return NextResponse.json({ error: "\\u063A\\u064A\\u0631 \\u0645\\u0635\\u0631\\u062D" }, { status: 401 });',
  "",
  "  try {",
  "    const [users, logs, pendingApprovals, pendingIntake, activeResearch, recentLogs] = await Promise.all([",
  "      prisma.users.count({ where: { is_active: true } }),",
  "      prisma.ai_logs.count(),",
  "      prisma.approvals.count({ where: { status: \"pending\" } }),",
  "      optionalModelCount(\"intake_records\", { where: { status: { in: [\"pending\", \"needs_review\"] } } }),",
  "      optionalModelCount(\"research_topics\", { where: { is_active: true } }),",
  "      prisma.ai_logs.findMany({ take: 8, orderBy: { created_at: \"desc\" } }),",
  "    ]);",
  "",
  "    return NextResponse.json({",
  "      success: true,",
  "      user: { name: user.full_name, role: user.role },",
  "      services: {",
  "        database: \"connected\",",
  "        assistantConfigured: Boolean(process.env.DEEPSEEK_API_KEY),",
  "        researchConfigured: Boolean(process.env.TAVILY_API_KEY && process.env.DEEPSEEK_API_KEY),",
  "        whatsappConfigured: Boolean(process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN),",
  "        telegramConfigured: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),",
  "      },",
  "      stats: { users, logs, pendingApprovals, pendingIntake, activeResearch },",
  "      recentLogs,",
  "    });",
  "  } catch (error) {",
  "    const raw = error instanceof Error ? error.message : \"Unknown error\";",
  "    const diagnostic = raw",
  '      .replace(/postgres(?:ql)?:\\/\\/[^\\s"\']+/gi, "[database URL]")',
  '      .replace(/(api[_-]?key|authorization|bearer)\\s*[:=]?\\s*[^\\s,;]+/gi, "$1 [redacted]")',
  "      .slice(0, 400);",
  '    console.error("[control-room] load failed:", diagnostic);',
  "    return NextResponse.json({",
  '      error: process.env.NODE_ENV === "development" ? diagnostic : "\\u062A\\u0639\\u0630\\u0631 \\u062A\\u062D\\u0645\\u064A\\u0644 \\u0644\\u0648\\u062D\\u0629 \\u0627\\u0644\\u062A\\u062D\\u0643\\u0645.",',
  "    }, { status: 503 });",
  "  }",
  "}",
  ""
].join("\n");

fs.writeFileSync(path.join(root, "app", "api", "control-room", "route.ts"), route, "utf8");

const overview = fs.readFileSync(path.join(root, "app", "control-room", "overview.tsx"), "utf8");
const states = overview.match(/const \[selectedLog, setSelectedLog\] = useState<Log \| null>\(null\);/g) || [];
if (states.length !== 1 || !overview.includes("onClick={() => setSelectedLog(log)}") || !overview.includes("{selectedLog &&")) {
  throw new Error("Log detail modal wiring is missing or duplicated.");
}

console.log("Fixed optional model counts and preserved Arabic via UTF-8-safe Unicode escapes.");
