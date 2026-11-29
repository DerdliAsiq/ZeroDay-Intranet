import { TRPCError } from "@trpc/server";

export function validatePassword(pw: string): string | null {
  if (pw.length < 10) return "Şifrə ən az 10 simvol olmalıdır";
  if (!/[a-z]/.test(pw)) return "Şifrə kiçik hərf ehtiva etməlidir";
  if (!/[A-Z]/.test(pw)) return "Şifrə böyük hərf ehtiva etməlidir";
  if (!/[0-9]/.test(pw)) return "Şifrə rəqəm ehtiva etməlidir";
  if (!/[@#$%&]/.test(pw)) return "Şifrə xüsusi simvol ehtiva etməlidir (@#$%&)";
  return null;
}

export function assertPassword(pw: string): void {
  const err = validatePassword(pw);
  if (err) throw new TRPCError({ code: "BAD_REQUEST", message: err });
}

const EXAMPLE_ADMIN_PASSWORDS = new Set(["degistir-bunu-123"]);

// Boot'ta seed edilecek admin şifresi politikaya uymuyorsa veya .env.example'daki
// örnek değerse hesap oluşturulmaz (tahmin edilebilir admin hesabı açılmasın).
export function adminSeedPasswordProblem(pw: string): string | null {
  if (EXAMPLE_ADMIN_PASSWORDS.has(pw)) return "ADMIN_PASSWORD .env.example'daki örnek değer";
  return validatePassword(pw);
}
