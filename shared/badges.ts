// Rozetin görünüşü yalnız bu açarlarla saxlanır: bazaya SVG və ya sərbəst rəng yazılmır,
// ona görə rozet adı/rəngi vasitəsilə səhifəyə kod yeridilə bilməz.
export const BADGE_COLORS = {
  emerald: "#10b981",
  blue: "#3b82f6",
  amber: "#f59e0b",
  rose: "#f43f5e",
  violet: "#8b5cf6",
  slate: "#64748b",
} as const;

export const BADGE_SHAPES = [
  "star",
  "shield",
  "bolt",
  "flag",
  "target",
  "key",
] as const;

export type BadgeColor = keyof typeof BADGE_COLORS;
export type BadgeShape = (typeof BADGE_SHAPES)[number];

// Yüklənən rozet şəkli: brauzer 256×256 PNG-yə çevirir, server yalnız PNG qəbul edir.
// 100 çeşid × 150 KB ≈ 15 MB: Supabase free (500 MB) üçün təhlükəsizdir.
export const BADGE_IMAGE_SIZE = 256;
export const BADGE_IMAGE_MAX_PX = 512;
export const BADGE_IMAGE_MAX_BYTES = 150_000;

// Bir mentorun yarada biləcəyi çeşid sayı yox, ümumi say: siyahı şişməsin.
export const MAX_BADGE_TYPES = 100;
