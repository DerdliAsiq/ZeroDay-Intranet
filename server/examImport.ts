import mammoth from "mammoth";
import { CHOICE_OPTION_COUNT, MAX_QUESTIONS, type QuestionInput } from "./exams";

// Word (.docx) faylından imtahan suallarını oxuyur. Bazaya heç nə yazmır: mentor əvvəlcə ön
// baxışı görür, sonra suallar `exams.replaceQuestions` ilə saxlanılır (orada yenidən yoxlanılır).
//
// Format (bax client/public/imtahan-sablon.docx):
//   1. Sual mətni                       ← nömrə istəyə bağlıdır; çox sətirli ola bilər
//   A) variant  ...  *C) düzgün variant  ← tək/çox seçimli: düz 5 variant (A–E), düzgün = "*"
//   Tip: çox seçimli                     ← istəyə bağlı; yoxdursa 2+ "*" = çox seçimli
//   Cavab: Doğru | Yanlış                ← Doğru/Yanlış sualı (variantsız)
//   Bal: 2                               ← istəyə bağlı, standart 1
//   # şərh                               ← "#" ilə başlayan sətirlər nəzərə alınmır

export const MAX_DOCX_BYTES = 5_000_000;
// Sıxılmış fayl açılanda yaddaşı doldurmasın (zip bomb).
const MAX_UNCOMPRESSED_BYTES = 50_000_000;

export type ParseResult = { questions: QuestionInput[]; errors: string[]; warnings: string[] };

type Line = { text: string; depth: number; hasImage: boolean };

// --- ZIP ölçü yoxlaması (End Of Central Directory → hər faylın açılmış ölçüsü) ---
export function checkZipSize(buf: Buffer): string | null {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return "Fayl .docx formatında deyil";
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return "Fayl zədələnib (.docx oxunmadı)";
  const entries = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || offset === 0xffffffff) return "Fayl çox böyükdür";
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) return "Fayl zədələnib (.docx oxunmadı)";
    const size = buf.readUInt32LE(offset + 24);
    if (size === 0xffffffff) return "Fayl çox böyükdür";
    total += size;
    if (total > MAX_UNCOMPRESSED_BYTES) return "Faylın məzmunu çox böyükdür";
    offset += 46 + buf.readUInt16LE(offset + 28) + buf.readUInt16LE(offset + 30) + buf.readUInt16LE(offset + 32);
  }
  return null;
}

// --- mammoth HTML → sətirlər (siyahı dərinliyi ilə; Word-un avtomatik nömrələməsi mətndə olmur) ---
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function htmlToLines(html: string): Line[] {
  const lines: Line[] = [];
  let depth = 0;
  let buf = "";
  let img = false;
  const flush = () => {
    const text = decode(buf).replace(/\s+/g, " ").trim();
    if (text || img) lines.push({ text, depth, hasImage: img });
    buf = "";
    img = false;
  };
  const re = /<(\/?)([a-z0-9]+)[^>]*>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[3] !== undefined) { buf += m[3]; continue; }
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (tag === "img") { img = true; continue; }
    if (tag === "br") { flush(); continue; }
    if (tag === "ol" || tag === "ul") { flush(); depth += closing ? -1 : 1; continue; }
    if (["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "tr"].includes(tag)) flush();
  }
  flush();
  return lines;
}

// --- sətirlər → suallar ---
type Draft = {
  no: number;
  text: string[];
  depth: number;
  options: { letter: string | null; text: string; correct: boolean }[];
  type: QuestionInput["type"] | null;
  tfAnswer: number | null;
  points: number | null;
  // "Cavab:" və ya "Bal:" sualı bağlayır: sonrakı mətn yeni sualdır. "Tip:" bağlamır (variantlardan əvvəl gəlir).
  closed: boolean;
  problems: string[];
  hasImage: boolean;
};

const OPTION_RE = /^(\*)?\s*([A-Za-z])\s*[).]\s*(\*)?\s*(.*)$/;
const NUMBER_RE = /^\d{1,3}\s*[.)]\s*/;
const META_RE = /^(bal|tip|cavab)\s*[:：]\s*(.*)$/i;
const LETTERS = "ABCDE";

function parseType(v: string): QuestionInput["type"] | null {
  const s = v.toLocaleLowerCase("az");
  if (/(çox|cox|multi)/.test(s)) return "multiple";
  if (/(tək|tek|single)/.test(s)) return "single";
  if (/(doğru|dogru|düz|duz|true)/.test(s)) return "true_false";
  return null;
}

function parseTrueFalse(v: string): number | null {
  const s = v.toLocaleLowerCase("az").replace(/[.!]$/, "").trim();
  if (["doğru", "dogru", "düz", "duz", "true", "d", "bəli", "beli"].includes(s)) return 0;
  if (["yanlış", "yanlis", "səhv", "sehv", "false", "y", "xeyr"].includes(s)) return 1;
  return null;
}

export function parseLines(lines: Line[]): ParseResult {
  const drafts: Draft[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  let cur: Draft | null = null;

  const startQuestion = (text: string, depth: number) => {
    cur = { no: drafts.length + 1, text: [text], depth, options: [], type: null, tfAnswer: null, points: null, closed: false, problems: [], hasImage: false };
    drafts.push(cur);
  };

  for (const line of lines) {
    const raw = line.text.trim();
    if (line.hasImage && cur) (cur as Draft).hasImage = true;
    if (!raw || raw.startsWith("#")) continue;
    const c = cur as Draft | null;

    const meta = raw.match(META_RE);
    if (meta) {
      if (!c) { errors.push(`"${raw}" sətri heç bir suala aid deyil`); continue; }
      const key = meta[1].toLocaleLowerCase("az");
      if (key !== "tip") c.closed = true;
      const value = meta[2].trim();
      if (key === "bal") {
        const n = Number(value.replace(",", "."));
        if (!Number.isInteger(n) || n < 0 || n > 100) c.problems.push(`bal 0–100 arasında tam ədəd olmalıdır ("${value}")`);
        else c.points = n;
      } else if (key === "tip") {
        const t = parseType(value);
        if (!t) c.problems.push(`naməlum tip "${value}" (tək seçimli / çox seçimli / doğru-yanlış)`);
        else c.type = t;
      } else {
        const tf = parseTrueFalse(value);
        if (tf === null) c.problems.push(`cavab "Doğru" və ya "Yanlış" olmalıdır ("${value}")`);
        else { c.tfAnswer = tf; c.type ??= "true_false"; }
      }
      continue;
    }

    const opt = raw.match(OPTION_RE);
    if (opt && c && !c.closed) {
      c.options.push({ letter: opt[2].toUpperCase(), text: opt[4].trim(), correct: !!(opt[1] || opt[3]) });
      continue;
    }
    // Word-un avtomatik hərflənmiş siyahısı: hərf mətndə olmur, amma sualdan daha dərin siyahı elementidir.
    if (c && !c.closed && line.depth > c.depth && !NUMBER_RE.test(raw)) {
      const star = raw.startsWith("*");
      c.options.push({ letter: null, text: raw.replace(/^\*\s*/, ""), correct: star });
      continue;
    }

    const numbered = NUMBER_RE.test(raw);
    const text = raw.replace(NUMBER_RE, "");
    if (c && !numbered && c.options.length === 0 && !c.closed && c.type === null) {
      c.text.push(text); // çox sətirli sual mətni
    } else {
      startQuestion(text, line.depth);
    }
  }

  const questions: QuestionInput[] = [];
  for (const d of drafts) {
    const label = `Sual ${d.no} ("${d.text.join(" ").slice(0, 40)}${d.text.join(" ").length > 40 ? "…" : ""}")`;
    const problems = [...d.problems];
    const text = d.text.join("\n").trim();
    if (!text) problems.push("sual mətni boşdur");
    if (d.hasImage) warnings.push(`${label}: şəkil köçürülmədi — yalnız mətn götürülür`);

    let q: QuestionInput | null = null;
    if (d.type === "true_false" || d.tfAnswer !== null) {
      if (d.options.length) problems.push("Doğru/Yanlış sualında A–E variantları olmamalıdır");
      if (d.tfAnswer === null) problems.push('"Cavab: Doğru" və ya "Cavab: Yanlış" sətri yoxdur');
      else q = { type: "true_false", text, options: [], correct: [d.tfAnswer], points: d.points ?? 1 };
    } else {
      if (d.options.length === 0) problems.push('variant yoxdur (A–E variantları və ya "Cavab: Doğru/Yanlış" yazın)');
      else if (d.options.length !== CHOICE_OPTION_COUNT) problems.push(`${CHOICE_OPTION_COUNT} variant (A–E) olmalıdır, ${d.options.length} tapıldı`);
      const lettered = d.options.filter((o) => o.letter !== null);
      if (lettered.length && lettered.map((o) => o.letter).join("") !== LETTERS.slice(0, lettered.length)) {
        problems.push(`variantlar A, B, C, D, E ardıcıllığında olmalıdır (tapıldı: ${lettered.map((o) => o.letter).join(", ")})`);
      }
      if (d.options.some((o) => !o.text)) problems.push("boş variant var");
      const correct = d.options.flatMap((o, i) => (o.correct ? [i] : []));
      if (d.options.length && correct.length === 0) problems.push('düzgün variant "*" ilə işarələnməyib');
      const type = d.type ?? (correct.length > 1 ? "multiple" : "single");
      if (type === "single" && correct.length > 1) problems.push(`tək seçimli sualda ${correct.length} düzgün variant var (çox seçimli üçün "Tip: çox seçimli" yazın)`);
      q = { type, text, options: d.options.map((o) => o.text), correct, points: d.points ?? 1 };
    }
    if (problems.length) errors.push(`${label}: ${problems.join("; ")}`);
    else if (q) questions.push(q);
  }

  if (drafts.length === 0) errors.push("Faylda sual tapılmadı");
  if (drafts.length > MAX_QUESTIONS) errors.push(`Ən çox ${MAX_QUESTIONS} sual ola bilər (${drafts.length} tapıldı)`);
  return { questions: errors.length ? [] : questions, errors, warnings };
}

export async function parseExamDocx(buf: Buffer): Promise<ParseResult> {
  if (buf.length > MAX_DOCX_BYTES) return { questions: [], errors: ["Fayl 5MB-dan böyük ola bilməz"], warnings: [] };
  const zipProblem = checkZipSize(buf);
  if (zipProblem) return { questions: [], errors: [zipProblem], warnings: [] };
  let html: string;
  try {
    const result = await mammoth.convertToHtml(
      { buffer: buf },
      // Şəkillər bazaya köçürülmür; yalnız işarə qalsın ki, xəbərdarlıq verək.
      { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
    );
    html = result.value;
  } catch {
    return { questions: [], errors: ["Word faylı oxunmadı (.docx olduğundan əmin olun)"], warnings: [] };
  }
  return parseLines(htmlToLines(html));
}
