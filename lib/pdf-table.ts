import { getDocumentProxy } from "unpdf";
import { toLines, type Cell, type Piece } from "@/lib/table-layout";

// استخراج أسطر من PDF نصي حسب مواضع الكلمات. لا يقرأ الصفحات الممسوحة ضوئيًا.

const MAX_PAGES = 20;

export async function readPdfLines(buffer: Buffer): Promise<Cell[][]> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  if (pdf.numPages > MAX_PAGES) throw new Error(`الحد الأقصى ${MAX_PAGES} صفحة.`);
  const lines: Cell[][] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const content = await (await pdf.getPage(number)).getTextContent();
    const pieces: Piece[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      pieces.push({ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, height: item.height || 10 });
    }
    lines.push(...toLines(pieces));
  }
  if (lines.length === 0) throw new Error("لا يوجد نص في هذا الملف (يبدو ممسوحًا ضوئيًا أو صورة). استخدم CSV أو Excel.");
  return lines;
}
