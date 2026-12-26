// ترتيب كلمات ذات مواضع (من PDF أو من قراءة صورة) في جدول. بلا مكتبات ليعمل في المتصفح أيضًا.

export const HEADERS = {
  name: ["medicine", "medicine_name", "drug", "item", "name", "name_ar", "barcode", "اسم الدواء", "اسم الصنف", "الصنف", "الدواء", "الباركود"],
  price: ["unit_price", "price", "السعر", "سعر الوحدة", "سعر"],
  currency: ["currency", "العملة"],
  unit: ["package_unit", "unit", "العبوة", "الوحدة"],
};

/** العناوين تُقارن دون فرق بين المسافة والشرطة السفلية. */
export function headerKey(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[\s_]+/g, " ");
}

export function headerIndex(texts: string[], names: string[]) {
  const wanted = names.map(headerKey);
  return texts.findIndex((text) => wanted.includes(headerKey(text)));
}

export function isHeader(texts: string[]) {
  return headerIndex(texts, HEADERS.name) >= 0 && headerIndex(texts, HEADERS.price) >= 0;
}

export type Piece = { text: string; x: number; y: number; width: number; height: number };
export type Cell = { text: string; center: number };

const ARABIC = /[\u0600-\u06FF]/;

/** كلمات السطر المتقاربة خلية واحدة، والفراغ الواسع يفصل الأعمدة. */
function toCells(line: Piece[]): Cell[] {
  const groups: Piece[][] = [];
  for (const piece of [...line].sort((a, b) => a.x - b.x)) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (group && last && piece.x - (last.x + last.width) < Math.max(piece.height, last.height) * 0.9) group.push(piece);
    else groups.push([piece]);
  }
  return groups.map((group) => {
    // العربية تُقرأ من اليمين.
    const ordered = group.some((piece) => ARABIC.test(piece.text)) ? [...group].reverse() : group;
    const end = group.at(-1)!;
    // بعض ملفات PDF تقطّع الكلمة العربية إلى حروف متلاصقة: لا نضع مسافة إلا عند فراغ ظاهر.
    const text = ordered.map((piece, index) => {
      const previous = ordered[index - 1];
      if (!previous) return piece.text;
      const [left, right] = previous.x < piece.x ? [previous, piece] : [piece, previous];
      return (right.x - left.x - left.width > piece.height * 0.15 ? " " : "") + piece.text;
    }).join("").replace(/\s+/g, " ").trim();
    return { text: text.normalize("NFKC"), center: (group[0].x + end.x + end.width) / 2 };
  });
}

/** يجمع الكلمات في أسطر. y يزداد نحو الأعلى كما في PDF. */
export function toLines(pieces: Piece[]): Cell[][] {
  const lines: Cell[][] = [];
  let line: Piece[] = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y)) {
    if (line.length && Math.abs(line[0].y - piece.y) > line[0].height * 0.5) { lines.push(toCells(line)); line = []; }
    line.push(piece);
  }
  if (line.length) lines.push(toCells(line));
  return lines;
}

/** يبني جدولًا: سطر العناوين ثم الصفوف، وكل خلية تذهب لأقرب عمود. */
export function toTable(lines: Cell[][]): string[][] {
  const start = lines.findIndex((line) => isHeader(line.map((cell) => cell.text)));
  if (start < 0) throw new Error("لم أجد سطر عناوين (اسم الدواء والسعر).");
  const header = lines[start];
  const title = header.map((cell) => cell.text);
  const rows = [title];
  for (const line of lines.slice(start + 1)) {
    if (line.map((cell) => cell.text).join("|") === title.join("|")) continue; // عناوين مكررة في كل صفحة
    const row = title.map(() => "");
    for (const cell of line) {
      let nearest = 0;
      header.forEach((column, index) => { if (Math.abs(column.center - cell.center) < Math.abs(header[nearest].center - cell.center)) nearest = index; });
      row[nearest] = row[nearest] ? `${row[nearest]} ${cell.text}` : cell.text;
    }
    rows.push(row);
  }
  return rows;
}
