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

// Boot'ta seed edilecek admin şifresi politikaya uymuyorsa veya .env.example'daki
// örnek değerse hesap oluşturulmaz (tahmin edilebilir admin hesabı açılmasın).
export function adminSeedPasswordProblem(pw: string): string | null {
  if (EXAMPLE_ADMIN_PASSWORDS.has(pw))
    return "ADMIN_PASSWORD .env.example'daki örnek değer";
  return validatePassword(pw);
}
