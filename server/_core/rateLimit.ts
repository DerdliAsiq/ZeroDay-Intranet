import { rateLimit } from "express-rate-limit";

function requestIdentifier(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const b = body as Record<string, unknown>;
  const first = b["0"];
  if (first && typeof first === "object") {
    const json = (first as Record<string, unknown>).json;
    if (json && typeof json === "object") {
      const value = (json as Record<string, unknown>).identifier ?? (json as Record<string, unknown>).email;
      if (typeof value === "string") return value.toLowerCase().trim();
    }
  }
  const value = b.identifier ?? b.email;
  return typeof value === "string" ? value.toLowerCase().trim() : "";
}

const message = { error: "Çox sayda cəhd. 10 dəqiqə sonra yenidən cəhd edin." };

export const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip ?? "unknown"}|${requestIdentifier(req.body)}`,
  skip: (req) => !req.path.includes("login"),
  message,
});

export const registrationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip ?? "unknown"}|${requestIdentifier(req.body)}`,
  skip: (req) => !req.path.includes("register"),
  message,
});

// IP bazlı üst sınır: farklı username'lerle limiter'ı aşarak pending hesap spam'ini engelle.
export const registrationIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => req.ip ?? "unknown",
  skip: (req) => !req.path.includes("register"),
  message,
});
