const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
require('dotenv').config();

const files = {
  'app/login/page.tsx': `"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BrainCircuit, Lock, User } from "lucide-react";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (res.ok) {
      router.push("/");
      router.refresh();
    } else {
      setError(data.error);
      setLoading(false);
    }
  };

  return (
    <div className="flex h-screen items-center justify-center bg-slate-950 p-4" dir="rtl">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl">
        <div className="flex flex-col items-center mb-8">
          <BrainCircuit className="w-16 h-16 text-emerald-400 mb-4" />
          <h1 className="text-2xl font-bold text-white">تسجيل الدخول</h1>
        </div>
        {error && <div className="bg-rose-500/10 border border-rose-500/50 text-rose-400 p-3 rounded-lg mb-6 text-sm text-center">{error}</div>}
        <form onSubmit={handleLogin} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">اسم المستخدم</label>
            <input type="text" onChange={(e) => setUsername(e.target.value)} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-emerald-500" placeholder="admin" required />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">كلمة المرور</label>
            <input type="password" onChange={(e) => setPassword(e.target.value)} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-emerald-500" placeholder="••••••••" required />
          </div>
          <button type="submit" disabled={loading} className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 rounded-lg disabled:opacity-50 transition-colors">
            {loading ? "جاري التحقق..." : "دخول النظام"}
          </button>
        </form>
      </div>
    </div>
  );
}`,
  'app/api/auth/login/route.ts': `import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

export async function POST(req: Request) {
  try {
    const { username, password } = await req.json();
    const user = await prisma.users.findUnique({ where: { username } });
    if (!user) return NextResponse.json({ error: "اسم المستخدم غير موجود" }, { status: 401 });
    const match = await bcrypt.compare(password, user.password_hash || "");
    if (!match) return NextResponse.json({ error: "كلمة المرور غير صحيحة" }, { status: 401 });
    
    (await cookies()).set("session", "active", { httpOnly: true, maxAge: 86400, path: "/" });
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: "حدث خطأ في الخادم" }, { status: 500 });
  }
}`,
  'app/api/auth/logout/route.ts': `import { NextResponse } from "next/server";
import { cookies } from "next/headers";
export async function POST() {
  (await cookies()).delete("session");
  return NextResponse.json({ success: true });
}`,
  'middleware.ts': `import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  const session = request.cookies.get("session")?.value;
  if (request.nextUrl.pathname.startsWith("/login")) {
    if (session) return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }
  if (!session) return NextResponse.redirect(new URL("/login", request.url));
  return NextResponse.next();
}
export const config = { matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"] };`
};

console.log("⏳ جاري إنشاء جميع ملفات صفحة الدخول والحماية...");
for (const [filePath, content] of Object.entries(files)) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

async function createAdmin() {
  console.log("⏳ جاري إدخال حساب المدير في قاعدة البيانات...");
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });
  try {
    const password_hash = await bcrypt.hash("123456", 10);
    await prisma.users.upsert({
      where: { username: "admin" },
      update: { password_hash },
      create: { username: "admin", full_name: "المدير العام", role: "admin", password_hash }
    });
    console.log("✅ تم بنجاح! (اسم المستخدم: admin | كلمة المرور: 123456)");
  } catch (error) {
    console.error("❌ حدث خطأ:", error.message);
  } finally {
    await prisma.$disconnect();
  }
}
createAdmin();