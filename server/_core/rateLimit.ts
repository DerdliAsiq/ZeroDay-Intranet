import type { NextFunction, Request, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

// IPv6 adresleri /56 bloğa indirger; aksi halde kullanıcı kendi bloğunda adres değiştirerek limiti atlar.
const clientIp = (req: Request) => ipKeyGenerator(req.ip ?? "unknown");

const AUTH_PROCEDURES = new Set(["auth.login", "auth.register"]);

// "/auth.login" veya batch için "/auth.me,auth.login" → ["auth.me", "auth.login"]
// tRPC path'i decodeURIComponent ile çözer; aynısını yapmazsak "/auth.l%6Fgin" veya
// "%2C" ile limiter atlanır.
export function procedureNames(path: string): string[] {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Bozuk encoding: tRPC de bu isteği reddeder; ham haliyle devam.
  }
  return decoded
    .replace(/^\/+/, "")
    .split(",")
    .map(p => p.trim())
    .filter(Boolean);
}

function callsProcedure(req: Request, name: string): boolean {
  return procedureNames(req.path).includes(name);
}

export function requestIdentifier(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const b = body as Record<string, unknown>;
  // batch: {"0":{"json":{...}}}, tekil httpLink: {"json":{...}}, düz: {...}
  const first =
    b["0"] && typeof b["0"] === "object"
      ? (b["0"] as Record<string, unknown>)
      : b;
  const json =
    first.json && typeof first.json === "object"
      ? (first.json as Record<string, unknown>)
      : first;
  const value = json.identifier ?? json.email;
  return typeof value === "string" ? value.toLowerCase().trim() : "";
}

// Şifre denenen çağrılar batch içinde yasak: tek HTTP isteğine çok sayıda deneme sığdırılıp
// rate-limit'in aşılmasını engeller (limiter HTTP isteği başına sayar).
const SINGLE_ONLY = new Set([...Array.from(AUTH_PROCEDURES), "exams.start"]);
export function rejectBatchedAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  // tRPC batch'teki çağrı sayısını path'ten alır ("a,b,c"); tek prosedürlü batch zararsızdır.
  const names = procedureNames(req.path);
  if (names.length > 1 && names.some(n => SINGLE_ONLY.has(n))) {
    res.status(400).json({ error: "Bu sorğu toplu (batch) göndərilə bilməz." });
    return;
  }
  next();
}

const message = {
  error: "Həddindən çox cəhd edildi. 10 dəqiqə sonra yenidən cəhd edin.",
};

export const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => `${clientIp(req)}|${requestIdentifier(req.body)}`,
  skip: req => !callsProcedure(req, "auth.login"),
  message,
});

// IP bazlı üst sınır: her denemede farklı identifier yazarak limiter'ı aşmayı engelle.
// Uğurlu girişlər sayılmır: sinif eyni IP arxasından birlikdə daxil ola bilsin.
export const loginIpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => clientIp(req),
  skip: req => !callsProcedure(req, "auth.login"),
  message,
});

export const registrationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => `${clientIp(req)}|${requestIdentifier(req.body)}`,
  skip: req => !callsProcedure(req, "auth.register"),
  message,
});

// IP bazlı üst sınır: farklı username'lerle limiter'ı aşarak pending hesap spam'ini engelle.
export const registrationIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  // Bir sinif (~30 nəfər) eyni IP-dən qeydiyyatdan keçə bilsin.
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => clientIp(req),
  skip: req => !callsProcedure(req, "auth.register"),
  message,
});

// İmtahan şifrəsi: əsas qoruma tələbə+imtahan bazlı blokdur (examCodeGuard). Bu, IP bazlı üst
// sınırdır; bütün sinif NAT arxasında eyni IP-dən gələ bildiyi üçün yüksək saxlanılır.
export const examStartIpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => clientIp(req),
  skip: req => !callsProcedure(req, "exams.start"),
  message,
});
