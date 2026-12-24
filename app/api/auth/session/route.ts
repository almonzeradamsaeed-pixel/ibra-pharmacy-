import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser({ allowUnverified: true });
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const role = normalizeRole(user.role);
  return NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role,
      aiDirectorOnly: role === "system_admin",
    },
  });
}
