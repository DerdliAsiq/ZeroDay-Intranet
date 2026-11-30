import { Document, Packer, Paragraph, TextRun } from "docx";

// İmtahan Word şablonunu yaradır: `pnpm exam:template` → client/public/imtahan-sablon.docx.
// Testlər də bu funksiya ilə real .docx faylları yaradıb parser-i yoxlayır.
// "docx" yalnız devDependency-dir; bu fayl server bundle-a daxil edilmir.

export type TemplateLine = string | { text: string; bold?: boolean; color?: string };

export const TEMPLATE_LINES: TemplateLine[] = [
  { text: "# ZERO DAY — İMTAHAN SUALLARI ŞABLONU", bold: true },
  { text: "# \"#\" ilə başlayan sətirlər sistem tərəfindən nəzərə alınmır — bu izahları silə bilərsiniz.", color: "666666" },
  { text: "# Qaydalar:", color: "666666" },
  { text: "#  • Hər sual yeni sətirdən başlayır (nömrə yazmaq istəyə bağlıdır: 1. 2. 3. …).", color: "666666" },
  { text: "#  • Tək və çox seçimli suallarda düz 5 variant olmalıdır: A) B) C) D) E)", color: "666666" },
  { text: "#  • Düzgün variantın qarşısına ulduz (*) qoyun: *C) …", color: "666666" },
  { text: "#  • Çox seçimli sual: bir neçə variantı * ilə işarələyin. Yalnız bir düzgün cavab varsa", color: "666666" },
  { text: "#    \"Tip: çox seçimli\" sətrini əlavə edin (əks halda tək seçimli sayılır).", color: "666666" },
  { text: "#  • Doğru/Yanlış sualı: variant yazmayın, \"Cavab: Doğru\" və ya \"Cavab: Yanlış\" yazın.", color: "666666" },
  { text: "#  • Bal istəyə bağlıdır (standart 1): \"Bal: 2\"", color: "666666" },
  { text: "#  • Çox seçimli sualda bal yalnız bütün düzgün variantlar seçiləndə verilir.", color: "666666" },
  { text: "#  • Şəkil və düsturlar köçürülmür — yalnız mətn.", color: "666666" },
  "",
  { text: "1. Python-da siyahının uzunluğunu hansı funksiya qaytarır?", bold: true },
  "A) size()",
  "*B) len()",
  "C) count()",
  "D) length()",
  "E) sizeof()",
  "Bal: 2",
  "",
  { text: "2. Aşağıdakılardan hansılar HTTP/HTTPS üçün standart portlardır?", bold: true },
  "*A) 80",
  "*B) 443",
  "C) 22",
  "D) 21",
  "E) 3306",
  "Bal: 3",
  "",
  { text: "3. Aşağıdakılardan hansı simmetrik şifrələmə alqoritmidir?", bold: true },
  "Tip: çox seçimli",
  "A) RSA",
  "*B) AES",
  "C) ECDSA",
  "D) Diffie-Hellman",
  "E) SHA-256",
  "",
  { text: "4. HTTPS trafiki standart olaraq 443-cü portdan keçir.", bold: true },
  "Cavab: Doğru",
  "",
  { text: "5. SQL injection yalnız MySQL verilənlər bazalarına təsir edir.", bold: true },
  "Cavab: Yanlış",
  "Bal: 1",
];

export async function buildExamDocx(lines: TemplateLine[]): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: lines.map((l) => {
          const line = typeof l === "string" ? { text: l } : l;
          return new Paragraph({ children: [new TextRun({ text: line.text, bold: line.bold, color: line.color })] });
        }),
      },
    ],
  });
  return Packer.toBuffer(doc);
}
