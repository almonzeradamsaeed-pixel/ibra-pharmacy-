import { createHash, createPrivateKey, createPublicKey, randomUUID, sign, verify } from "node:crypto";

export type CapabilityPermit = {
  version: 1;
  permit_id: string;
  approval_id: string;
  digest: string;
  tool: string;
  arguments: Record<string, unknown>;
  scope: { database: "pharmadol"; allowed_operations: string[] };
  expires_at: string;
  single_use: true;
  issued_by: "pdp_gateway";
  subject: string;
  delegated_to: "pep_runtime";
  signature: string;
};

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("NON_CANONICAL_NUMBER");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (!value || typeof value !== "object") throw new Error("NON_CANONICAL_VALUE");
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return "{" + entries.map(([key, item]) => JSON.stringify(key) + ":" + canonicalJson(item)).join(",") + "}";
}

function keyFromEnv(name: string, kind: "private" | "public") {
  const encoded = process.env[name];
  if (!encoded) throw new Error(name + " is not configured.");
  const pem = Buffer.from(encoded, "base64").toString("utf8");
  return kind === "private" ? createPrivateKey(pem) : createPublicKey(pem);
}

function unsignedPermit(input: Omit<CapabilityPermit, "digest" | "signature">) {
  return {
    version: input.version,
    permit_id: input.permit_id,
    approval_id: input.approval_id,
    tool: input.tool,
    arguments: input.arguments,
    scope: input.scope,
    expires_at: input.expires_at,
    single_use: input.single_use,
    issued_by: input.issued_by,
    subject: input.subject,
    delegated_to: input.delegated_to,
  };
}

export function createPermit(input: {
  approval_id: string;
  tool: string;
  arguments: Record<string, unknown>;
  subject: string;
  expires_at: Date;
}) {
  const base = {
    version: 1 as const,
    permit_id: randomUUID(),
    approval_id: input.approval_id,
    tool: input.tool,
    arguments: input.arguments,
    scope: { database: "pharmadol" as const, allowed_operations: [input.tool] },
    expires_at: input.expires_at.toISOString(),
    single_use: true as const,
    issued_by: "pdp_gateway" as const,
    subject: input.subject,
    delegated_to: "pep_runtime" as const,
  };
  const digest = createHash("sha256").update(canonicalJson(unsignedPermit(base))).digest("hex");
  const payload = { ...base, digest };
  const signature = sign(null, Buffer.from(canonicalJson(payload)), keyFromEnv("PDP_PRIVATE_KEY_BASE64", "private")).toString("base64url");
  return { ...payload, signature } satisfies CapabilityPermit;
}

export function verifyPermit(permit: CapabilityPermit) {
  const { signature, digest, ...base } = permit;
  const expectedDigest = createHash("sha256").update(canonicalJson(unsignedPermit(base))).digest("hex");
  if (expectedDigest !== digest) return false;
  return verify(null, Buffer.from(canonicalJson({ ...base, digest })), keyFromEnv("PDP_PUBLIC_KEY_BASE64", "public"), Buffer.from(signature, "base64url"));
}

export function signReceipt(payload: Record<string, unknown>) {
  const canonical = canonicalJson(payload);
  const current_hash = createHash("sha256").update(canonical).digest("hex");
  const signature = sign(null, Buffer.from(canonical), keyFromEnv("PEP_PRIVATE_KEY_BASE64", "private")).toString("base64url");
  return { current_hash, signature };
}

export function verifyReceiptSignature(payload: Record<string, unknown>, signature: string, expectedHash: string) {
  const canonical = canonicalJson(payload);
  const actualHash = createHash("sha256").update(canonical).digest("hex");
  if (actualHash !== expectedHash) return false;
  return verify(null, Buffer.from(canonical), keyFromEnv("PEP_PUBLIC_KEY_BASE64", "public"), Buffer.from(signature, "base64url"));
}

export function hashChainReceipt(payload: Record<string, unknown>, previousHash: string | null) {
  const canonical = canonicalJson({ previous_hash: previousHash, payload });
  const current_hash = createHash("sha256").update(canonical).digest("hex");
  const signature = sign(null, Buffer.from(canonical), keyFromEnv("PEP_PRIVATE_KEY_BASE64", "private")).toString("base64url");
  return { current_hash, signature, signed_payload: { previous_hash: previousHash, payload } };
}

export function verifyHashChainReceipt(payload: Record<string, unknown>, previousHash: string | null, currentHash: string, signature: string) {
  const canonical = canonicalJson({ previous_hash: previousHash, payload });
  const digest = createHash("sha256").update(canonical).digest("hex");
  if (digest !== currentHash) return false;
  return verify(null, Buffer.from(canonical), keyFromEnv("PEP_PUBLIC_KEY_BASE64", "public"), Buffer.from(signature, "base64url"));
}