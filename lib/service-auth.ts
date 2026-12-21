import { timingSafeEqual } from "node:crypto";

export function hasServiceToken(request: Request, name = "COUNCIL_SERVICE_TOKEN") {
  const expected = process.env[name];
  if (!expected || expected.length < 32) return false;
  const presented = request.headers.get("authorization") ?? "";
  const expectedBytes = Buffer.from(`Bearer ${expected}`);
  const presentedBytes = Buffer.from(presented);
  return expectedBytes.length === presentedBytes.length && timingSafeEqual(expectedBytes, presentedBytes);
}