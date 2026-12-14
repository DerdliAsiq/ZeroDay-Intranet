import type { NextFunction, Request, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

// IPv6 adresleri /56 bloğa indirger; aksi halde kullanıcı kendi bloğunda adres değiştirerek limiti atlar.
const clientIp = (req: Request) => ipKeyGenerator(req.ip ?? "unknown");

const AUTH_PROCEDURES = new Set(["auth.login", "auth.register"]);

// tRPC express adapter yalnız SON "/"-dən sonrasını prosedur adı sayır, sonra decode edir.
// Eyni sıra olmalıdır: əks halda "/x/auth.login" və ya "/auth.l%6Fgin" limiter'dən keçir.
export function procedureNames(path: string): string[] {
  let decoded = path.slice(path.lastIndexOf("/") + 1);
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Bozuk encoding: tRPC de bu isteği reddeder; ham haliyle devam.
  }
  return decoded
    .split(",")
    .map(p => p.trim())
    .filter(Boolean);
}

function callsProcedure(req: Request, name: string): boolean {
  return procedureNames(req.path).includes(name);
}

// batch yalnız "?batch=1" olanda: tRPC də belə qərar verir. Əks halda saxta "0" sahəsi
// limiter'ə başqa hesab göstərə bilərdi.
export function requestIdentifier(body: unknown, batch = false): string {
  if (!body || typeof body !== "object") return "";
  const b = body as Record<string, unknown>;
  // batch: {"0":{"json":{...}}}, tekil httpLink: {"json":{...}}, düz: {...}
  const first =
    batch && b["0"] && typeof b["0"] === "object"
      ? (b["0"] as Record<string, unknown>)
      : b;
  const json =
    first.json && typeof first.json === "object"
      ? (first.json as Record<string, unknown>)
      : first;
  const value = json.identifier ?? json.email;
  return typeof value === "string" ? value.toLowerCase().trim() : "";
}

const identifierKey = (req: Request) =>
  `${clientIp(req)}|${requestIdentifier(req.body, req.query.batch === "1")}`;

const HTTP_CODES = {
  BAD_REQUEST: [400, -32600],
  UNAUTHORIZED: [401, -32001],
  TOO_MANY_REQUESTS: [429, -32029],
} as const;

// tRPC-dən əvvəl verilən rədd cavabı tRPC formatında olmalıdır, yoxsa client mesajı oxuya
// bilmir ("Unable to transform response from server"). Batch sorğusunda hər çağırışa bir cavab.
export function trpcReject(
  req: Request,
  res: Response,
  code: keyof typeof HTTP_CODES,
  message: string
) {
  const [httpStatus, rpcCode] = HTTP_CODES[code];
  const body = {
    error: {
      json: { message, code: rpcCode, data: { code, httpStatus } },
    },
  };
  res
    .status(httpStatus)
    .json(
      req.query.batch === "1" ? procedureNames(req.path).map(() => body) : body
    );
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
    trpcReject(
      req,
      res,
      "BAD_REQUEST",
      "Bu sorğu toplu (batch) göndərilə bilməz."
    );
    return;
  }
  next();
}

const handler = (req: Request, res: Response) =>
  trpcReject(
    req,
    res,
    "TOO_MANY_REQUESTS",
    "Həddindən çox cəhd edildi. 10 dəqiqə sonra yenidən cəhd edin."
  );

export const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: identifierKey,
  skip: req => !callsProcedure(req, "auth.login"),
  handler,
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
  handler,
});

export const registrationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: identifierKey,
  skip: req => !callsProcedure(req, "auth.register"),
  handler,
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
  handler,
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
  handler,
});
