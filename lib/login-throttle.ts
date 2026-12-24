import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const WINDOW_MS = 15 * 60 * 1000;
export const THROTTLE_MESSAGE = "محاولات كثيرة. أعد المحاولة بعد 15 دقيقة.";

function clientIp(request: Request) {
  // يضبط Vercel هذا العنوان؛ خلف وسيط آخر يجب التأكد أنه لا يقبل قيمة العميل.
  return (request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown").slice(0, 64);
}

/** تُسجَّل المحاولة قبل فحص كلمة المرور حتى لا تتجاوز الطلبات المتزامنة الحد. */
export async function reserveAttempt(request: Request, username: string) {
  const name = username.trim().toLowerCase().slice(0, 50);
  const ip = clientIp(request);
  try {
    const attempt = await prisma.login_attempts.create({ data: { username: name, ip_address: ip }, select: { id: true } });
    const since = new Date(Date.now() - WINDOW_MS);
    const [pair, byIp, byUser] = await Promise.all([
      prisma.login_attempts.count({ where: { username: name, ip_address: ip, created_at: { gte: since } } }),
      prisma.login_attempts.count({ where: { ip_address: ip, created_at: { gte: since } } }),
      prisma.login_attempts.count({ where: { username: name, created_at: { gte: since } } }),
    ]);
    const blocked = pair > 5 || byIp > 20 || byUser > 30;
    if (blocked) await prisma.login_attempts.delete({ where: { id: attempt.id } });
    return { blocked, succeed: async () => { await prisma.login_attempts.deleteMany({ where: { username: name, ip_address: ip } }); } };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      console.error("login_attempts table missing: login throttling is OFF. Apply the migration.");
      return { blocked: false, succeed: async () => {} };
    }
    throw error;
  }
}
