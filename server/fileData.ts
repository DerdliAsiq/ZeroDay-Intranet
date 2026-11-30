// Təhvil faylı brauzerdən FileReader.readAsDataURL ilə gəlir: "data:<tip>;base64,<base64>".
// Başqa formada olan dəyər (məs. "javascript:...") qəbul edilmir: yükləmə linkinə düşəndə XSS idi.
const DATA_URL_RE = /^data:[\w.+-]*(?:\/[\w.+-]+)?(?:;[\w.+-]+=[\w.+-]+)*;base64,([A-Za-z0-9+/]*={0,2})$/;

export type FileDataCheck = { ok: boolean; size: number };

// Ölçü həmişə vergüldən sonrakı BÜTÜN hissədən hesablanır (əvvəl "a,b,c"də yalnız "b" sayılırdı).
export function checkFileData(value: string): FileDataCheck {
  // Boş (0 bayt) fayl üçün FileReader yalnız "data:" qaytarır.
  if (value === "data:") return { ok: true, size: 0 };
  const comma = value.indexOf(",");
  const base64 = comma === -1 ? value : value.slice(comma + 1);
  const size = Buffer.byteLength(base64, "base64");
  return { ok: DATA_URL_RE.test(value), size };
}
