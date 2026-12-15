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

// Bir mentorun yarada biləcəyi çeşid sayı yox, ümumi say: siyahı şişməsin.
export const MAX_BADGE_TYPES = 100;
