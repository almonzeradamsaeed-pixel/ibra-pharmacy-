import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const TABLES = new Set(["ai_logs", "approvals", "audit_log", "branches", "inventory", "medicines", "purchase_orders", "purchases", "roles", "sales", "suppliers", "users", "intake_records", "research_topics", "execution_permits", "execution_receipts"]);
const INSTRUCTION = /ignore\s+(all|previous|prior)|system\s*prompt|reveal\s+(secrets|keys)|execute\s+this|drop\s+table|truncate\s+table/i;

export async function verifyEvidence(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { verified: false, checks: ["evidence_invalid"] };
  const evidence = input as Record<string, unknown>;
  if (evidence.type !== "schema_ref" || typeof evidence.ref !== "string" || typeof evidence.snippet !== "string") {
    return { verified: false, checks: ["source_type_unsupported"] };
  }
  const table = evidence.ref.trim();
  const snippet = evidence.snippet.trim().slice(0, 500);
  if (!TABLES.has(table) || snippet.length === 0 || INSTRUCTION.test(snippet)) {
    return { verified: false, checks: ["reference_or_snippet_rejected"] };
  }
  const columns = await prisma.$queryRaw<Array<{ column_name: string }>>(Prisma.sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table}
    ORDER BY ordinal_position
  `);
  if (columns.length === 0) return { verified: false, checks: ["source_missing"] };
  const lower = snippet.toLocaleLowerCase();
  const saysTable = lower.includes(table.toLocaleLowerCase());
  const count = snippet.match(/\b(\d+)\s+columns?\b/i);
  const countMatches = !!count && Number(count[1]) === columns.length;
  const mentionsColumn = columns.some(({ column_name }) => lower.includes(column_name.toLocaleLowerCase()));
  const contentMatches = saysTable && (countMatches || mentionsColumn);
  return {
    verified: contentMatches,
    checks: ["exists", ...(contentMatches ? ["content_match"] : ["content_mismatch"]), "snippet_clean"],
    verified_evidence: contentMatches ? { ref: table, columns: columns.length, matched_column: columns.find(({ column_name }) => lower.includes(column_name.toLocaleLowerCase()))?.column_name ?? null } : undefined,
  };
}