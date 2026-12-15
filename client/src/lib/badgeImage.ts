import { BADGE_IMAGE_MAX_BYTES, BADGE_IMAGE_SIZE } from "@shared/badges";

const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];
const MAX_INPUT_BYTES = 5_000_000;
const PREFIX = "data:image/png;base64,";

// Seçilən şəkli 256×256 şəffaf PNG-yə çevirir (nisbət pozulmur, kənarlar şəffaf qalır).
// Server yalnız bu PNG-ni qəbul edir; canvas EXIF kimi gizli məlumatı da atır.
export async function fileToBadgePng(file: File): Promise<string> {
  if (!ACCEPTED.includes(file.type))
    throw new Error("Yalnız PNG, JPG və ya WebP");
  if (file.size > MAX_INPUT_BYTES) throw new Error("Fayl 5 MB-dan böyükdür");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Şəkil açıla bilmədi");
  });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = BADGE_IMAGE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Brauzer şəkli çevirə bilmir");
  const scale = Math.min(
    BADGE_IMAGE_SIZE / bitmap.width,
    BADGE_IMAGE_SIZE / bitmap.height
  );
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(
    bitmap,
    (BADGE_IMAGE_SIZE - w) / 2,
    (BADGE_IMAGE_SIZE - h) / 2,
    w,
    h
  );
  bitmap.close();
  const url = canvas.toDataURL("image/png");
  const bytes = Math.ceil(((url.length - PREFIX.length) * 3) / 4);
  if (bytes > BADGE_IMAGE_MAX_BYTES)
    throw new Error("Şəkil çox mürəkkəbdir (150 KB-dan böyük): sadələşdirin");
  return url;
}
