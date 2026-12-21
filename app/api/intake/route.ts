import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const records = await prisma.intake_records.findMany({
    take: 100,
    orderBy: { received_at: "desc" },
    include: { attachments: { select: { id: true, file_name: true, content_type: true, file_size: true } } },
  });
  return NextResponse.json({ records });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > 8 * 1024 * 1024) return NextResponse.json({ error: "حجم الطلب يتجاوز الحد المسموح." }, { status: 413 });
    const body: unknown = await request.json();
    const contentValue = body && typeof body === "object" && "content" in body && typeof body.content === "string"
      ? body.content.trim()
      : "";
    const rawAttachments = body && typeof body === "object" && "attachments" in body && Array.isArray(body.attachments)
      ? body.attachments
      : [];
    if (rawAttachments.length > 5) return NextResponse.json({ error: "الحد الأقصى 5 مرفقات لكل مدخل." }, { status: 400 });

    const allowedTypes: Record<string, string> = {
      ".csv": "text/csv",
      ".txt": "text/plain",
      ".json": "application/json",
      ".pdf": "application/pdf",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
    };
    const attachments: Array<{ file_name: string; content_type: string; file_size: number; file_data: Buffer }> = [];
    let totalSize = 0;
    for (const raw of rawAttachments) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return NextResponse.json({ error: "بيانات مرفق غير صالحة." }, { status: 400 });
      }
      const item = raw as Record<string, unknown>;
      const originalName = typeof item.fileName === "string" ? item.fileName : "";
      const fileName = originalName.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 255);
      const extension = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
      const contentType = allowedTypes[extension];
      const encoded = typeof item.data === "string" ? item.data : "";
      if (!fileName || !contentType || !encoded || encoded.length > 2.8 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
        return NextResponse.json({ error: `نوع أو اسم الملف غير مسموح: ${fileName || "مرفق"}.` }, { status: 400 });
      }
      const fileData = Buffer.from(encoded, "base64");
      if (fileData.length === 0 || fileData.length > 2 * 1024 * 1024 ||
          fileData.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
        return NextResponse.json({ error: `حجم أو ترميز الملف غير صالح: ${fileName}.` }, { status: 400 });
      }
      const signatureValid =
        (contentType === "image/png" && fileData.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
        (contentType === "image/jpeg" && fileData[0] === 255 && fileData[1] === 216 && fileData[2] === 255) ||
        (contentType === "image/webp" && fileData.toString("ascii", 0, 4) === "RIFF" && fileData.toString("ascii", 8, 12) === "WEBP") ||
        (contentType === "application/pdf" && fileData.toString("ascii", 0, 5) === "%PDF-") ||
        contentType === "text/csv" || contentType === "text/plain" || contentType === "application/json";
      if (!signatureValid) return NextResponse.json({ error: `محتوى الملف لا يطابق نوعه: ${fileName}.` }, { status: 400 });
      totalSize += fileData.length;
      if (totalSize > 5 * 1024 * 1024) return NextResponse.json({ error: "إجمالي المرفقات يتجاوز 5 ميغابايت." }, { status: 400 });
      attachments.push({ file_name: fileName, content_type: contentType, file_size: fileData.length, file_data: fileData });
    }

    const content = contentValue || (attachments.length ? `مرفقات: ${attachments.map((item) => item.file_name).join("، ")}` : "");
    if (!content || content.length > 25000) {
      return NextResponse.json({ error: "اكتب مدخلًا بحد أقصى 25000 حرف، أو أرفق ملفًا." }, { status: 400 });
    }
    const record = await prisma.intake_records.create({
      data: {
        channel: "manual",
        content,
        created_by: user.id,
        status: "pending",
        ...(attachments.length ? { attachments: { create: attachments.map((attachment) => ({ ...attachment, file_data: Uint8Array.from(attachment.file_data) })) } } : {}),
      },
      include: { attachments: { select: { id: true, file_name: true, content_type: true, file_size: true } } },
    });
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    console.error("Failed to save intake record", error);
    return NextResponse.json({ error: "تعذر حفظ المدخل." }, { status: 500 });
  }
}

