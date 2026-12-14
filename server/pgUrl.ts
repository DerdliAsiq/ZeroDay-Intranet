// Uzaq Postgres bağlantısı şifrələnsin. URL-də sslmode varsa və ya baza lokaldırsa, dəyişmirik.
// shortcut: sertifikat yoxlanmır (Supabase öz CA-sı ilə imzalayır); tam yoxlama lazımdırsa
// CA faylını verib sslmode=verify-full istifadə edin.
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function withTls(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (LOCAL.has(parsed.hostname) || parsed.searchParams.has("sslmode"))
    return url;
  return `${url}${url.includes("?") ? "&" : "?"}sslmode=no-verify`;
}
