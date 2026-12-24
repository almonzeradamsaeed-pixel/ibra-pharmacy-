import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
export async function GET() {
  const user = await getCurrentUser({ allowUnverified: true });
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  return NextResponse.json({ enabled: user.mfa_enabled === true, verified: user.mfa_verified === true });
}