import { cookies } from "next/headers";
import { decrypt, SESSION_COOKIE } from "@/lib/session";

export { decrypt, encrypt, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session";

export async function getSession() {
  return decrypt((await cookies()).get(SESSION_COOKIE)?.value);
}
