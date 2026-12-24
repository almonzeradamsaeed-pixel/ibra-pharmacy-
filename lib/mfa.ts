import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function encryptionKey() {
  const key = Buffer.from(process.env.MFA_ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function createTotpSecret() {
  const bytes = randomBytes(20);
  let bits = 0, value = 0, output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(secret: string) {
  let bits = 0, value = 0;
  const bytes: number[] = [];
  for (const char of secret.replace(/=+$/g, "").toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid TOTP secret.");
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}

export function sealTotpSecret(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

export function openTotpSecret(sealed: string) {
  const packed = Buffer.from(sealed, "base64");
  if (packed.length < 29) throw new Error("Invalid encrypted TOTP secret.");
  const iv = packed.subarray(0, 12), tag = packed.subarray(12, 28), encrypted = packed.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function totpUri(secret: string, username: string) {
  const label = encodeURIComponent("Pharmadol:" + username);
  const params = new URLSearchParams({ secret, issuer: "Pharmadol", algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function codeAt(secret: string, timestamp: number) {
  const counter = BigInt(Math.floor(timestamp / 30000));
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(counter);
  const digest = createHmac("sha1", decodeBase32(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | ((digest[offset + 1] & 0xff) << 16) | ((digest[offset + 2] & 0xff) << 8) | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

/** يعيد رقم الخطوة الزمنية المطابقة، أو null. */
export function matchTotpStep(secret: string, candidate: unknown, now = Date.now()) {
  if (typeof candidate !== "string" || !/^\d{6}$/.test(candidate)) return null;
  const given = Buffer.from(candidate);
  for (const offset of [-30_000, 0, 30_000]) {
    const expected = Buffer.from(codeAt(secret, now + offset));
    if (given.length === expected.length && timingSafeEqual(given, expected)) return Math.floor((now + offset) / 30000);
  }
  return null;
}

export function verifyTotp(secret: string, candidate: unknown, now = Date.now()) {
  return matchTotpStep(secret, candidate, now) !== null;
}

export function createRecoveryCodes() {
  return Array.from({ length: 8 }, () => randomBytes(8).toString("hex"));
}

export function hashRecoveryCode(code: string) {
  return createHash("sha256").update(code.trim().toLowerCase()).digest("hex");
}