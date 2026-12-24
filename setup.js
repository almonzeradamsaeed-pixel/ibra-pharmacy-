// إنشاء أول حساب مدير بأمان. لا يكتب ملفات ولا يغيّر كلمة مرور حساب موجود.
//   ADMIN_USERNAME=... ADMIN_PASSWORD=... node setup.js
//   node setup.js --check-default   (فحص فقط: هل يستخدم حساب ما 123456؟)
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");
require("dotenv").config();

function problem(username, password) {
  if (!/^[A-Za-z0-9._-]{3,50}$/.test(username) || username.toLowerCase() === "admin") return "اختر ADMIN_USERNAME من 3 إلى 50 حرفًا إنجليزيًا، وليس admin.";
  if (password.length < 12 || Buffer.byteLength(password, "utf8") > 72) return "كلمة المرور من 12 حرفًا على الأقل ولا تزيد على 72 بايت.";
  if (password.toLowerCase().includes(username.toLowerCase())) return "كلمة المرور تحتوي اسم المستخدم.";
  if ([/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length < 3) return "استخدم ثلاثة أنواع من الحروف والأرقام والرموز.";
  return null;
}

async function main(prisma) {
  if (process.argv.includes("--check-default")) {
    const users = await prisma.users.findMany({ select: { username: true, password_hash: true } });
    const affected = [];
    for (const user of users) if (await bcrypt.compare("123456", user.password_hash)) affected.push(user.username);
    console.log(affected.length ? "غيّر فورًا كلمة مرور: " + affected.join(", ") : "لا يوجد حساب بكلمة المرور الافتراضية.");
    return affected.length ? 2 : 0;
  }
  const username = (process.env.ADMIN_USERNAME ?? "").trim();
  const password = process.env.ADMIN_PASSWORD ?? "";
  const error = problem(username, password);
  if (error) { console.error(error); return 1; }
  if (await prisma.users.findFirst({ where: { role: { in: ["system_admin", "admin", "owner"] } }, select: { id: true } })) {
    console.error("يوجد مدير مسبقًا؛ لم يتغير شيء.");
    return 1;
  }
  const user = await prisma.users.create({ data: { username, full_name: (process.env.ADMIN_FULL_NAME || "مدير النظام").slice(0, 100), role: "system_admin", password_hash: await bcrypt.hash(password, 12) } });
  await prisma.audit_log.create({ data: { user_id: user.id, action: "security.admin_bootstrap", table_name: "users", record_id: user.id } });
  console.log("تم إنشاء المدير. فعّل المصادقة الثنائية عند أول دخول.");
  return 0;
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
main(prisma)
  .then((code) => { process.exitCode = code; })
  .catch((error) => { console.error("تعذر الإعداد:", error.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
