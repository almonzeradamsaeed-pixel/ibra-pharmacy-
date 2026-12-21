import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export async function GET(_request: Request, context: { params: Promise<{ id: string; attachmentId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id, attachmentId } = await context.params;
  const attachment = await prisma.intake_attachments.findFirst({
    where: { id: attachmentId, intake_id: id },
    select: { file_name: true, content_type: true, file_data: true },
  });
  if (!attachment) return NextResponse.json({ error: "المرفق غير موجود." }, { status: 404 });

  const safeName = attachment.file_name.replace(/["\\\r\n]/g, "_");
  return new NextResponse(attachment.file_data, {
    headers: {
      "Content-Type": attachment.content_type,
      "Content-Disposition": `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(attachment.file_name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
