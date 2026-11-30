import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { TrpcContext } from "./_core/context";
import { checkZipSize, htmlToLines, parseExamDocx, parseLines } from "./examImport";
import { normalizeQuestion } from "./exams";
import { TEMPLATE_LINES, buildExamDocx, type TemplateLine } from "./examTemplate";
import { appRouter } from "./routers";

const docx = (lines: TemplateLine[]) => buildExamDocx(lines);
const FIVE = ["A) bir", "B) iki", "*C) üç", "D) dörd", "E) beş"];

describe("Word şablonu", () => {
  it("hazır şablon xətasız oxunur: 5 sual, üç tip, ballar", async () => {
    const r = await parseExamDocx(await docx(TEMPLATE_LINES));
    expect(r.errors).toEqual([]);
    expect(r.questions.map((q) => q.type)).toEqual(["single", "multiple", "multiple", "true_false", "true_false"]);
    expect(r.questions[0]).toMatchObject({ text: "Python-da siyahının uzunluğunu hansı funksiya qaytarır?", correct: [1], points: 2 });
    expect(r.questions[0].options).toEqual(["size()", "len()", "count()", "length()", "sizeof()"]);
    expect(r.questions[1]).toMatchObject({ correct: [0, 1], points: 3 });
    expect(r.questions[2]).toMatchObject({ type: "multiple", correct: [1], points: 1 });
    expect(r.questions[3]).toMatchObject({ correct: [0], options: [] });
    expect(r.questions[4]).toMatchObject({ correct: [1] });
    // Server-in yoxlamasından da keçir (replaceQuestions eyni funksiyanı işlədir).
    expect(r.questions.every((q) => normalizeQuestion(q).ok)).toBe(true);
  });

  it("repozitoriyadakı yüklənə bilən şablon faylı da xətasızdır", async () => {
    const file = await readFile(new URL("../client/public/imtahan-sablon.docx", import.meta.url));
    const r = await parseExamDocx(file);
    expect(r.errors).toEqual([]);
    expect(r.questions).toHaveLength(5);
  });

  it("nömrəsiz və çox sətirli sual mətni", async () => {
    const r = await parseExamDocx(await docx(["Aşağıdakı kod nə çap edir?", "print(2 ** 3)", ...FIVE, "Yer kürəsi yastıdır.", "Cavab: Səhv"]));
    expect(r.errors).toEqual([]);
    expect(r.questions[0].text).toBe("Aşağıdakı kod nə çap edir?\nprint(2 ** 3)");
    expect(r.questions[1]).toMatchObject({ type: "true_false", correct: [1] });
  });
});

describe("səhvlər sual nömrəsi ilə göstərilir və heç nə saxlanılmır", () => {
  it("5 variant tələbi, ulduz, ardıcıllıq, tip və cavab səhvləri", async () => {
    const r = await parseExamDocx(await docx([
      "1. Dörd variant", "A) a", "*B) b", "C) c", "D) d",
      "2. Ulduzsuz", "A) a", "B) b", "C) c", "D) d", "E) e",
      "3. Ardıcıllıq", "A) a", "*C) c", "B) b", "D) d", "E) e",
      "4. Tək amma iki ulduz", "Tip: tək seçimli", "*A) a", "*B) b", "C) c", "D) d", "E) e",
      "5. Cavabsız doğru/yanlış", "Tip: doğru-yanlış",
      "6. Bal səhvi", ...FIVE, "Bal: iki",
      "7. Yaxşı sual", ...FIVE,
    ]));
    expect(r.questions).toEqual([]);
    expect(r.errors).toHaveLength(6);
    expect(r.errors[0]).toMatch(/^Sual 1 .*5 variant \(A–E\) olmalıdır, 4 tapıldı/);
    expect(r.errors[1]).toMatch(/^Sual 2 .*düzgün variant "\*" ilə işarələnməyib/);
    expect(r.errors[2]).toMatch(/^Sual 3 .*A, B, C, D, E ardıcıllığında/);
    expect(r.errors[3]).toMatch(/^Sual 4 .*tək seçimli sualda 2 düzgün variant/);
    expect(r.errors[4]).toMatch(/^Sual 5 .*"Cavab: Doğru"/);
    expect(r.errors[5]).toMatch(/^Sual 6 .*bal 0–100/);
  });

  it("6-cı variant və naməlum doğru/yanlış cavabı", async () => {
    const r = await parseExamDocx(await docx(["Altı variant", ...FIVE, "F) altı", "Doğru/yanlış", "Cavab: bəlkə"]));
    expect(r.errors[0]).toMatch(/6 tapıldı/);
    expect(r.errors[1]).toMatch(/"Doğru" və ya "Yanlış"/);
  });

  it("boş fayl və suala aid olmayan sətir", async () => {
    expect((await parseExamDocx(await docx(["# yalnız şərh"]))).errors).toEqual(["Faylda sual tapılmadı"]);
    expect((await parseExamDocx(await docx(["Bal: 2", "Sual", ...FIVE]))).errors[0]).toMatch(/heç bir suala aid deyil/);
  });
});

describe("Word-un avtomatik nömrələnmiş siyahıları", () => {
  it("nömrə və hərf mətndə olmasa da siyahı strukturundan variantlar tapılır", () => {
    const html = "<ol><li>Hansı port SSH-dır?<ol><li>21</li><li>*22</li><li>80</li><li>443</li><li>3389</li></ol></li>"
      + "<li>TCP bağlantı yönümlüdür.</li></ol><p>Cavab: Doğru</p>";
    const r = parseLines(htmlToLines(html));
    expect(r.errors).toEqual([]);
    expect(r.questions[0]).toMatchObject({ type: "single", text: "Hansı port SSH-dır?", options: ["21", "22", "80", "443", "3389"], correct: [1] });
    expect(r.questions[1]).toMatchObject({ type: "true_false", correct: [0] });
  });

  it("şəkilli sual üçün xəbərdarlıq verilir", () => {
    const r = parseLines(htmlToLines(`<p>Şəkildəki port?</p><p><img src="" /></p>${FIVE.map((o) => `<p>${o}</p>`).join("")}`));
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toMatch(/şəkil köçürülmədi/);
  });

  it("HTML entity-lər açılır", () => {
    expect(htmlToLines("<p>a &lt; b &amp;&amp; c</p>")[0].text).toBe("a < b && c");
  });
});

describe("fayl təhlükəsizliyi", () => {
  it("docx olmayan fayl rədd edilir", async () => {
    expect((await parseExamDocx(Buffer.from("salam dünya, bu docx deyil"))).errors[0]).toMatch(/docx formatında deyil/);
  });

  it("açılmış ölçüsü çox böyük olan zip (zip bomb) açılmadan rədd edilir", async () => {
    const buf = Buffer.from(await docx(TEMPLATE_LINES));
    expect(checkZipSize(buf)).toBeNull();
    const cd = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buf.writeUInt32LE(60_000_000, cd + 24); // ilk faylın "açılmış ölçüsü"
    expect(checkZipSize(buf)).toMatch(/çox böyükdür/);
    expect((await parseExamDocx(buf)).questions).toEqual([]);
  });
});

describe("parseWord API", () => {
  const ctx = (role: "mentor" | "student"): TrpcContext => ({
    user: {
      id: 3, openId: null, name: "M", email: null, username: "m", passwordHash: null, sessionVersion: 0,
      status: "approved", loginMethod: "password", role, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  });

  it("yalnız mentor/admin və yalnız .docx; xülasə qaytarır", async () => {
    const fileData = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${(await docx(TEMPLATE_LINES)).toString("base64")}`;
    await expect(appRouter.createCaller(ctx("student")).exams.parseWord({ fileName: "a.docx", fileData }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(appRouter.createCaller(ctx("mentor")).exams.parseWord({ fileName: "a.pdf", fileData }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    const r = await appRouter.createCaller(ctx("mentor")).exams.parseWord({ fileName: "Sinaq.DOCX", fileData });
    expect(r.summary).toEqual({ total: 5, single: 1, multiple: 2, trueFalse: 2, maxScore: 8 });
  });
});
