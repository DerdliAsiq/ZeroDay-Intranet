import { TRPCError } from "@trpc/server";
import { validatePasswordRules } from "@shared/password";

export function validatePassword(pw: string): string | null {
  return validatePasswordRules(pw);
}

export function assertPassword(pw: string): void {
  const err = validatePassword(pw);
  if (err) throw new TRPCError({ code: "BAD_REQUEST", message: err });
}

const EXAMPLE_ADMIN_PASSWORDS = new Set(["degistir-bunu-123"]);

const EXAMPLE_JWT_SECRET = "uzun-rastgele-bir-secret";

// Bu açarla sessiya imzalanır: boş, nümunə və ya qısa açarla server açılmır, əks halda
// istənilən adam admin token'i düzəldə bilər.
export function jwtSecretProblem(secret: string): string | null {
  if (!secret) return "JWT_SECRET boşdur";
  if (secret === EXAMPLE_JWT_SECRET)
    return "JWT_SECRET .env.example'daki nümunə dəyərdir";
  if (secret.length < 32) return "JWT_SECRET ən azı 32 simvol olmalıdır";
  return null;
}

// Boot'ta seed edilecek admin şifresi politikaya uymuyorsa veya .env.example'daki
// örnek değerse hesap oluşturulmaz (tahmin edilebilir admin hesabı açılmasın).
export function adminSeedPasswordProblem(pw: string): string | null {
  if (EXAMPLE_ADMIN_PASSWORDS.has(pw))
    return "ADMIN_PASSWORD .env.example'daki örnek değer";
  return validatePassword(pw);
}
