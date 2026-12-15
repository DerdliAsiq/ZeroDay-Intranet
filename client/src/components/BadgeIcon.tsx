import { useState } from "react";
import { BADGE_COLORS, type BadgeColor } from "@shared/badges";

// Yüklənmiş şəklin ünvanı. ?v= şəkil dəyişəndə dəyişir, ona görə brauzer köhnəsini göstərmir.
export function badgeImageUrl(
  badgeId: number,
  hasImage: boolean,
  updatedAt: Date | string | null
) {
  return hasImage
    ? `/api/badge-image/${badgeId}?v=${updatedAt ? new Date(updatedAt).getTime() : 0}`
    : undefined;
}

// Rozetin şəkli: yüklənmiş PNG varsa o, yoxsa tam müstəqil SVG (xarici şrift, CSS dəyişəni yoxdur) —
// ona görə sonradan olduğu kimi PNG-yə çevrilə bilər. Rənglər sabitdir, tema ilə dəyişmir.
const GLYPHS: Record<string, React.ReactNode> = {
  star: (
    <polygon points="32,12 38,26 54,27 42,37 46,52 32,44 18,52 22,37 10,27 26,26" />
  ),
  shield: (
    <path d="M32 12 L48 18 V32 C48 42 41 49 32 53 C23 49 16 42 16 32 V18 Z" />
  ),
  bolt: <polygon points="36,10 20,36 30,36 26,54 44,26 33,26" />,
  flag: <path d="M20 12 H24 V52 H20 Z M24 14 H46 L40 24 L46 34 H24 Z" />,
  target: (
    <>
      <circle
        cx="32"
        cy="32"
        r="18"
        fill="none"
        stroke="#fff"
        strokeWidth="4"
      />
      <circle cx="32" cy="32" r="9" fill="none" stroke="#fff" strokeWidth="4" />
      <circle cx="32" cy="32" r="3" />
    </>
  ),
  key: (
    <>
      <circle cx="24" cy="32" r="9" fill="none" stroke="#fff" strokeWidth="5" />
      <rect x="31" y="30" width="23" height="5" />
      <rect x="44" y="35" width="5" height="8" />
      <rect x="37" y="35" width="4" height="6" />
    </>
  ),
};

export default function BadgeIcon({
  color,
  shape,
  name,
  size = 48,
  imageUrl,
}: {
  color: string;
  shape: string;
  name: string;
  size?: number;
  imageUrl?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (imageUrl && !failed)
    return (
      <img
        src={imageUrl}
        alt={name}
        width={size}
        height={size}
        className="shrink-0 rounded-full object-contain"
        onError={() => setFailed(true)}
      />
    );
  const fill = BADGE_COLORS[color as BadgeColor] ?? BADGE_COLORS.slate;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      role="img"
      aria-label={name}
      className="shrink-0"
    >
      <circle cx="32" cy="32" r="30" fill={fill} />
      <circle
        cx="32"
        cy="32"
        r="26"
        fill="none"
        stroke="#fff"
        strokeOpacity=".4"
        strokeWidth="2"
      />
      <g fill="#fff">{GLYPHS[shape] ?? GLYPHS.star}</g>
    </svg>
  );
}
