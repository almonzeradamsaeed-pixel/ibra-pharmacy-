import { cookies } from "next/headers";
import { encrypt, SESSION_COOKIE, SESSION_MAX_AGE, type SessionPayload } from "@/lib/session";

export async function setSessionCookie(payload: SessionPayload) {
  (await cookies()).set(SESSION_COOKIE, await encrypt(payload), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: SESSION_MAX_AGE, path: "/",
  });
}
