import type { Request, Response } from "express";
import { BADGE_IMAGE_MAX_BYTES, BADGE_IMAGE_MAX_PX } from "@shared/badges";
import { authenticateRequest } from "./_core/auth";
import { getBadgeImage, getUserSpecialtyIds, hasBadgeAward } from "./db";

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_DATA_URL = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/;

// Brauzer şəkli artıq 256×256 PNG-yə çevirir; server yalnız bunu qəbul edir: imza, IHDR ölçüsü
// və həcm yoxlanır. SVG/JPEG saxlanmır (SVG içində skript ola bilər).
export function parseBadgePng(value: string): Buffer | null {
  // Base64 baytdan ~1.37x böyükdür: nəhəng mətn deşifrə edilmədən atılır.
  if (value.length > BADGE_IMAGE_MAX_BYTES * 1.4 + 64) return null;
  const match = PNG_DATA_URL.exec(value);
  if (!match) return null;
  const png = Buffer.from(match[1], "base64");
  if (png.length < 33 || png.length > BADGE_IMAGE_MAX_BYTES) return null;
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (png.toString("latin1", 12, 16) !== "IHDR") return null;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width < 1 || height < 1) return null;
  if (width > BADGE_IMAGE_MAX_PX || height > BADGE_IMAGE_MAX_PX) return null;
  return png;
}

// Şəkli kim görür: admin hamısını, mentor öz ixtisasındakı və ümumi rozetlərin, tələbə yalnız
// öz rozetinin şəklini. Digər hallarda 404 (rozetin olub-olmaması bilinməsin).
async function mayView(
  user: { id: number; role: string },
  badge: { id: number; specialtyId: number | null }
) {
  if (user.role === "admin") return true;
  if (user.role === "mentor") {
    const ids = await getUserSpecialtyIds(user.id);
    return (
      ids.length > 0 &&
      (badge.specialtyId === null || ids.includes(badge.specialtyId))
    );
  }
  return hasBadgeAward(user.id, badge.id);
}

export async function badgeImageHandler(req: Request, res: Response) {
  try {
    const user = await authenticateRequest(req).catch(() => null);
    if (!user) {
      res.status(401).end();
      return;
    }
    const id = Number(req.params.id);
    const badge =
      Number.isInteger(id) && id > 0 ? await getBadgeImage(id) : undefined;
    if (!badge?.imageData || !(await mayView(user, badge))) {
      res.status(404).end();
      return;
    }
    // Ünvanda ?v=<sürüm> var: şəkil dəyişəndə ünvan da dəyişir, ona görə uzun saxlama təhlükəsizdir.
    res.set({
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(Buffer.from(badge.imageData, "base64"));
  } catch (error) {
    console.error("[badge-image]", error);
    res.status(500).end();
  }
}
