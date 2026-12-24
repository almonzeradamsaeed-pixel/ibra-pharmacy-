const COMMON = new Set(["password1234", "123456789012", "qwerty123456", "admin1234567", "pharmacy1234"]);

/** يعيد رسالة الخطأ أو null إن كانت كلمة المرور مقبولة. */
export function passwordProblem(password: unknown, username: string): string | null {
  if (typeof password !== "string" || password.length < 12) return "كلمة المرور يجب ألا تقل عن 12 حرفًا.";
  if (Buffer.byteLength(password, "utf8") > 72) return "كلمة المرور أطول من 72 بايت.";
  if (COMMON.has(password.toLowerCase())) return "كلمة المرور شائعة جدًا.";
  if (password.toLowerCase().includes(username.toLowerCase())) return "كلمة المرور يجب ألا تحتوي اسم المستخدم.";
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  return classes < 3 ? "استخدم ثلاثة أنواع على الأقل: حروف صغيرة وكبيرة وأرقام ورموز." : null;
}
