import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canApprove, getCurrentUser } from "@/lib/current-user";
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Request failed." }, { status: 401 });
  try {
    const entries = await prisma.staff_points.findMany({ orderBy: { created_at: "desc" }, take: 200, include: { users: { select: { id: true, full_name: true } }, awarded_by_user: { select: { full_name: true } } } });
    const sums = new Map<string,{user_id:string;name:string;points:number}>();
    for (const e of entries) { const v = sums.get(e.user_id) ?? { user_id:e.user_id, name:e.users.full_name, points:0 }; v.points += e.points; sums.set(e.user_id,v); }
    return NextResponse.json({ entries, totals: [...sums.values()].sort((a,b)=>b.points-a.points), ready:true, canManage:canApprove(u.role) });
  } catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return NextResponse.json({ entries:[], totals:[], ready:false, canManage:canApprove(u.role) }); return NextResponse.json({ error: "Request failed." }, { status:503 }); }
}
export async function POST(request: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Request failed." }, { status:401 });
  if (!canApprove(u.role)) return NextResponse.json({ error: "Request failed." }, { status:403 });
  try {
    const b = await request.json() as Record<string,unknown>, user_id = typeof b.user_id === "string" ? b.user_id : "", points = Number(b.points), reason = typeof b.reason === "string" ? b.reason.trim().slice(0,300) : "";
    if (!user_id || !Number.isSafeInteger(points) || points < 1 || points > 5000 || !reason) return NextResponse.json({ error: "Request failed." }, { status:400 });
    const entry = await prisma.staff_points.create({ data:{ user_id, points, reason, awarded_by:u.id } });
    await prisma.audit_log.create({ data:{ user_id:u.id, action:"staff_points.award", table_name:"staff_points", record_id:entry.id, new_data:{ user_id,points,reason } } });
    return NextResponse.json({entry},{status:201});
  } catch { return NextResponse.json({error:"Request failed."},{status:503}); }
}

