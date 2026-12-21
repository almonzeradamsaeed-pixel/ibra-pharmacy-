import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { hashChainReceipt } from "@/lib/capabilities";

export async function appendSecurityEvent(tx: Prisma.TransactionClient, input: { chainId: string; invocationId: string; eventType: string; actorId?: string | null; payload: Record<string, unknown> }) {
  await tx.$queryRaw<Array<{ locked: unknown }>>(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext('pharmadol_security_event_chain')) AS locked`);
  const previous = await tx.security_events.findFirst({ orderBy: [{ created_at: "desc" }, { id: "desc" }], select: { current_hash: true } });
  const id = randomUUID();
  const createdAt = new Date();
  const data = { id, chain_id: input.chainId, invocation_id: input.invocationId, event_type: input.eventType, actor_id: input.actorId ?? null, payload: input.payload, created_at: createdAt.toISOString() };
  const signed = hashChainReceipt(data, previous?.current_hash ?? null);
  return tx.security_events.create({ data: { id, chain_id: input.chainId, invocation_id: input.invocationId, event_type: input.eventType, actor_id: input.actorId ?? null, payload: input.payload as Prisma.InputJsonObject, created_at: createdAt, previous_hash: previous?.current_hash ?? null, current_hash: signed.current_hash, signature: signed.signature } });
}