// اختبار شامل على قاعدة مؤقتة داخل GitHub Actions فقط. لا يلمس أي قاعدة حقيقية.
import assert from "node:assert/strict";
import { createCipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import pg from "pg";

const url = process.env.DATABASE_URL;
assert.match(url, /@localhost:5432\/ci$/, "يُشغَّل على قاعدة CI المحلية فقط");
const BASE = "http://localhost:3000";
const db = new pg.Client({ connectionString: url });
await db.connect();
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const insert = async (table, row) => {
  const keys = Object.keys(row);
  return (await one(`insert into ${table} (${keys.join(",")}) values (${keys.map((_, i) => "$" + (i + 1)).join(",")}) returning *`, Object.values(row)));
};

const PASSWORD = "Test-Passw0rd-123";
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const seal = (text) => {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", Buffer.from(process.env.MFA_ENCRYPTION_KEY, "base64"), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
};
const totp = (offsetMs = 0) => {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0; const bytes = [];
  for (const ch of SECRET) { value = (value << 5) | abc.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor((Date.now() + offsetMs) / 30000)));
  const d = createHmac("sha1", Buffer.from(bytes)).update(counter).digest(); const o = d[d.length - 1] & 15;
  return String((d.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
};

const hash = await bcrypt.hash(PASSWORD, 12);
const branch = await insert("branches", { name: "فرع الاختبار" });
const mk = async (username, role, mfa) => {
  const user = await insert("users", { username, full_name: username, role, password_hash: hash, mfa_enabled: mfa, mfa_secret: mfa ? seal(SECRET) : null });
  await insert("user_branches", { user_id: user.id, branch_id: branch.id, is_primary: true });
  return user;
};
const cashier = await mk("cashier1", "employee", false);
await mk("manager1", "branch_manager", true);
await mk("admin1", "system_admin", true);
await insert("shifts", { branch_id: branch.id, responsible_user_id: cashier.id, created_by: cashier.id, starts_at: new Date(Date.now() - 3600_000) });
await insert("payment_methods", { code: "cash", name: "نقدي" });
const supplier = await insert("suppliers", { name: "مورد" });
const medicine = await insert("medicines", { name_ar: "دواء اختبار" });
const batch = await insert("inventory", { medicine_id: medicine.id, batch_number: "B1", quantity: 100, selling_price: 5, cost_price: 3 });
const stock = async () => (await one("select quantity from inventory where id=$1", [batch.id])).quantity;

async function call(cookie, method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})), cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
const login = async (username, code) => {
  const res = await call(null, "POST", "/api/auth/login", { username, password: PASSWORD, totp: code });
  assert.equal(res.status, 200, `دخول ${username}: ${JSON.stringify(res.data)}`);
  return res.cookie;
};
const step = (name) => console.log("✓ " + name);
const expect = (res, status) => assert.equal(res.status, status, JSON.stringify(res.data));

const c = await login("cashier1");
const m = await login("manager1", totp());
const a = await login("admin1", totp());
step("الدخول مع المصادقة الثنائية");

const unit = await call(m, "POST", "/api/medicine-units", { medicine_id: medicine.id, unit_name: "شريط", factor: 10 });
expect(unit, 201);
const unitId = unit.data.unit.id;
const sale = (extra = {}) => call(c, "POST", "/api/sales", { request_key: randomUUID(), items: [{ medicine_id: medicine.id, unit_id: unitId, quantity: 1 }], payment_method: "cash", ...extra });

const two = await sale({ items: [{ medicine_id: medicine.id, unit_id: unitId, quantity: 2 }] });
expect(two, 201);
assert.equal(Number(two.data.sale.total), 100);
assert.equal(await stock(), 80);
step("بيع شريطين: خصم 20 حبة والإجمالي 100");

const discount = { discount: 15, discount_reason: "اختبار" };
const asked = await sale(discount);
expect(asked, 202);
assert.equal(await stock(), 80);
assert.ok(await one("select id from approvals where id=$1 and status='pending'", [asked.data.approval_id]), "طلب الموافقة محفوظ");
const again = await sale({ ...discount, discount_approval_id: asked.data.approval_id });
expect(again, 202);
assert.equal(again.data.approval_id, asked.data.approval_id);
step("الخصم الكبير ينتظر المدير دون خصم مخزون");

expect(await call(m, "POST", `/v1/approvals/${asked.data.approval_id}/approve/approve`, { totp: totp(30_000) }), 201);
const done = await sale({ ...discount, discount_approval_id: asked.data.approval_id });
expect(done, 201);
assert.equal(Number(done.data.sale.total), 35);
assert.equal(await stock(), 70);
const reuse = await sale({ ...discount, discount_approval_id: asked.data.approval_id });
expect(reuse, 202);
assert.notEqual(reuse.data.approval_id, asked.data.approval_id);
step("بعد الموافقة يكتمل البيع مرة واحدة فقط");

const order = (unit_cost) => call(m, "POST", "/api/purchase-orders", { supplier_id: supplier.id, items: [{ medicine_id: medicine.id, unit_id: unitId, quantity: 3, unit_cost }] });
const po = await order(30);
expect(po, 202);
assert.equal(po.data.order.purchase_order_items[0].quantity, 30);
assert.equal(Number(po.data.order.purchase_order_items[0].unit_cost), 3);
expect(await order(31.01), 400);
step("الشراء بالشريط يتحول للحبة، ويرفض السعر غير القابل للقسمة");

const orderId = po.data.order.id;
expect(await call(m, "PATCH", `/api/purchase-orders/${orderId}`, { status: "approved" }), 200);
const itemId = po.data.order.purchase_order_items[0].id;
expect(await call(m, "POST", `/api/purchase-orders/${orderId}/receive`, { invoice_number: "INV-1", items: [{ purchase_order_item_id: itemId, batch_number: "B2", expiry_date: "2030-01-01", selling_price: 5 }] }), 200);
assert.equal((await one("select quantity from inventory where batch_number='B2'")).quantity, 30);
assert.equal(Number((await one("select total_price from purchases where invoice_number='INV-1'")).total_price), 90);
step("استلام أمر الشراء يضيف المخزون ويحسب الإجمالي");

const created = await call(a, "POST", "/api/users", { username: "newuser", fullName: "مستخدم جديد", password: "Another-Passw0rd-9", role: "employee", branchId: branch.id });
expect(created, 201);
expect(await call(null, "POST", "/api/auth/login", { username: "newuser", password: "Another-Passw0rd-9" }), 200);
expect(await call(c, "POST", "/api/users", { username: "x-user", fullName: "x", password: "Another-Passw0rd-9", role: "system_admin" }), 403);
step("إنشاء المستخدم للمدير فقط");

const cheap = await insert("medicines", { name_ar: "دواء دون التكلفة", reorder_level: 20 });
await insert("inventory", { medicine_id: cheap.id, batch_number: "C1", quantity: 5, selling_price: 2, cost_price: 3 });
const below = await sale({ items: [{ medicine_id: cheap.id, quantity: 1 }] });
expect(below, 202);
const list = await call(c, "GET", "/api/sales");
expect(list, 200);
assert.ok(list.data.sales.length && list.data.sales.every((s) => s.sale_items.every((i) => i.unit_cost === undefined)));
step("البيع دون التكلفة ينتظر المدير، والتكلفة مخفية عن الكاشير");

const receipt = list.data.sales[0].receipt_number;
const found = await call(c, "GET", `/api/sales?q=${receipt}`);
assert.equal(found.data.sales[0].receipt_number, receipt);
assert.ok(found.data.sales[0].users.full_name);
assert.equal((await call(c, "GET", "/api/sales?from=2020-01-01&to=2020-01-02")).data.sales.length, 0);
step("سجل المبيعات: بحث برقم الفاتورة وتصفية بالتاريخ واسم الكاشير");
const alerts = await call(c, "GET", "/api/alerts");
expect(alerts, 200);
const low = alerts.data.alerts.find((x) => x.medicine_id === cheap.id && x.type === "low");
assert.equal(low?.suggested, 15, JSON.stringify(alerts.data));
step("تنبيه النقص مع كمية الطلب المقترحة");

const bulkItem = await insert("medicines", { name_ar: "دواء كمية" });
await insert("inventory", { medicine_id: bulkItem.id, batch_number: "W1", quantity: 100, selling_price: 5, cost_price: 3 });
// 60 حبة: الربح 120، سقف التجزئة 48 وسقف الجملة الموقوف 66.
expect(await sale({ items: [{ medicine_id: bulkItem.id, quantity: 60 }], discount: 60, discount_reason: "جملة" }), 202);
step("سقف الجملة موقوف");

expect(await call(c, "POST", "/api/categories", { name: "مسكنات" }), 403);
expect(await call(m, "POST", "/api/categories", { name: "مسكنات" }), 201);
expect(await call(m, "POST", "/api/categories", { name: "مسكنات" }), 409);
await db.query("update medicines set category=$1 where id=$2", ["مسكنات", medicine.id]);
expect(await call(m, "PATCH", "/api/categories", { name: "مسكنات", new_name: "مسكنات الألم" }), 403);
expect(await call(a, "PATCH", "/api/categories", { name: "مسكنات", new_name: "مسكنات الألم" }), 200);
assert.equal((await one("select category from medicines where id=$1", [medicine.id])).category, "مسكنات الألم");
expect(await call(a, "PATCH", "/api/categories", { name: "مسكنات الألم", is_active: false }), 200);
expect(await call(m, "POST", "/api/medicines", { name_ar: "دواء بفئة معطلة", category: "مسكنات الألم" }), 400);
const categoryList = await call(c, "GET", "/api/categories");
assert.deepEqual(categoryList.data.categories, [{ name: "مسكنات الألم", is_active: false, count: 1 }]);
step("إدارة الفئات: الصلاحيات وإعادة التسمية والتعطيل");

const stockView = await call(c, "GET", "/api/inventory");
assert.ok(stockView.data.batches.length && stockView.data.batches.every((b) => b.cost_price === null));
expect(await call(c, "GET", "/api/price-review"), 403);
const review = await call(m, "GET", "/api/price-review");
expect(review, 200);
assert.equal(review.data.rows.find((r) => r.medicine_id === cheap.id)?.below_cost, true, JSON.stringify(review.data));
step("التكلفة مخفية عن الكاشير، ومراجعة الأسعار تكشف البيع دون التكلفة");

const ask = await call(c, "POST", "/api/edit-requests", { targetArea: "Users", description: "تعديل اسمي" });
expect(ask, 201);
expect(await call(m, "POST", "/api/edit-requests", { targetArea: "Users", description: "x" }), 403);
const id = ask.data.request.id;
expect(await call(c, "PATCH", "/api/edit-requests", { id, status: "Approved" }), 403);
expect(await call(m, "PATCH", "/api/edit-requests", { id, status: "Approved" }), 200);
expect(await call(m, "PATCH", "/api/edit-requests", { id, status: "Rejected" }), 409);
expect(await call(m, "PATCH", "/api/edit-requests", { id, status: "Applied" }), 403);
expect(await call(a, "PATCH", "/api/edit-requests", { id, status: "Applied" }), 200);
assert.equal((await call(c, "GET", "/api/edit-requests")).data.requests[0].status, "Applied");
step("طلبات التعديل: إرسال ثم موافقة ثم تطبيق، دون تكرار أو تجاوز صلاحية");

const managerReport = await call(m, "GET", "/api/reports");
expect(managerReport, 200);
assert.ok(managerReport.data.purchases.some((p) => p.invoice_number === "INV-1"));
const cashierReport = await call(c, "GET", "/api/reports");
expect(cashierReport, 200);
assert.equal(cashierReport.data.purchases, null);
assert.equal(cashierReport.data.summary.monthlyPurchaseTotal, null);
step("التقارير: سجلات المشتريات للمدير فقط");

const upload = async (cookie) => {
  const form = new FormData();
  form.set("file", new File(["medicine_name,unit_price\nدواء إختبار,١٢٫٥\nصنف غير معروف,4\n"], "list.csv", { type: "text/csv" }));
  const res = await fetch(BASE + "/api/price-list", { method: "POST", headers: { origin: BASE, cookie }, body: form });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
expect(await upload(c), 403);
const preview = await upload(m);
expect(preview, 200);
assert.deepEqual(preview.data.rows.map((r) => [r.status, r.medicine_id, r.price]), [["matched", medicine.id, 12.5], ["not_found", "", 4]]);
// PDF نصي صغير: سطر عناوين وصف واحد.
const pdfText = [["medicine_name", 50, 700], ["unit_price", 300, 700], ["Unknown item", 50, 670], ["7", 300, 670]].map(([text, x, y]) => `BT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET`).join("\n");
const pdf = `%PDF-1.4
1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj
2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj
3 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>> endobj
4 0 obj <</Length ${pdfText.length}>> stream
${pdfText}
endstream endobj
5 0 obj <</Type/Font/Subtype/Type1/BaseFont/Helvetica>> endobj
trailer <</Root 1 0 R>>
%%EOF`;
const pdfForm = new FormData();
pdfForm.set("file", new File([pdf], "list.pdf", { type: "application/pdf" }));
const pdfRes = await fetch(BASE + "/api/price-list", { method: "POST", headers: { origin: BASE, cookie: m }, body: pdfForm });
assert.equal(pdfRes.status, 200);
assert.deepEqual((await pdfRes.json()).rows.map((r) => [r.name, r.price]), [["Unknown item", 7]]);
const quote = { items: [{ medicine_id: medicine.id, supplier_id: supplier.id, unit_price: 12.5 }] };
expect(await call(c, "POST", "/api/supplier-quotes", quote), 403);
expect(await call(m, "POST", "/api/supplier-quotes", quote), 201);
assert.deepEqual((await call(c, "GET", "/api/supplier-quotes")).data.quotes, []);
step("استيراد قائمة الأسعار: معاينة ثم اعتماد، وأسعار الموردين مخفية عن الكاشير");

await db.end();
console.log("كل الاختبارات نجحت");
