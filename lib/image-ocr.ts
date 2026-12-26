import { toLines, toTable, type Piece } from "@/lib/table-layout";

// قراءة صورة قائمة أسعار داخل المتصفح؛ الصورة لا تُرفع إلى الخادم.
// الناتج نص CSV يراجعه المستخدم ويصححه قبل المطابقة.

type Box = { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } };

export function wordsToCsv(words: Box[]) {
  const pieces: Piece[] = words.filter((word) => word.text.replace(/[|\s\u200e\u200f]/g, "")).map((word) => ({
    text: word.text.replace(/[|\u200e\u200f]/g, ""),
    x: word.bbox.x0,
    y: -(word.bbox.y0 + word.bbox.y1) / 2,
    width: word.bbox.x1 - word.bbox.x0,
    height: word.bbox.y1 - word.bbox.y0,
  }));
  const lines = toLines(pieces);
  if (lines.length === 0) throw new Error("لم أقرأ أي نص في الصورة. صوّر القائمة بإضاءة أوضح ومن الأعلى مباشرة.");
  let table: string[][];
  try {
    table = toTable(lines);
  } catch {
    // بلا عناوين واضحة: نعرض الأسطر كما قُرئت ليرتبها المستخدم.
    table = [["medicine_name", "unit_price"], ...lines.map((line) => line.map((cell) => cell.text))];
  }
  return table.map((row) => row.map((cell) => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell).join(",")).join("\n");
}

export async function readImage(file: File, onProgress: (percent: number) => void) {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(["ara", "eng"], 1, { logger: (message) => { if (message.status === "recognizing text") onProgress(Math.round(message.progress * 100)); } });
  try {
    const { data } = await worker.recognize(file, {}, { blocks: true });
    return wordsToCsv((data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) => line.words))));
  } finally {
    await worker.terminate();
  }
}
