import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { hasServiceToken } from "@/lib/service-auth";
import { getVerifiedReceipt } from "@/lib/pep";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!hasServiceToken(request) && !(await getCurrentUser())) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id } = await context.params;
  const receipt = await getVerifiedReceipt(id);
  return receipt ? NextResponse.json(receipt) : NextResponse.json({ error: "الإيصال غير موجود." }, { status: 404 });
}