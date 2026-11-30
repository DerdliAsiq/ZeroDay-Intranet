// Şifrə qaydaları: server yoxlaması və qeydiyyat formasındakı canlı siyahı eyni mənbədən gəlir.
// Xüsusi simvol: hərf, rəqəm və boşluq olmayan istənilən simvol (! . - _ @ # * və s.).
// Unicode hərfləri (ə, ö, ş...) hərf sayılır, simvol yox.
const SPECIAL_RE = new RegExp("[^\\p{L}\\p{N}\\s]", "u");

export type PasswordRule = { id: string; label: string; error: string; test: (pw: string) => boolean };

export const PASSWORD_RULES: PasswordRule[] = [
  { id: "length", label: "Ən az 10 simvol", error: "Şifrə ən az 10 simvol olmalıdır", test: (pw) => pw.length >= 10 },
  { id: "lower", label: "Kiçik hərf (a-z)", error: "Şifrədə kiçik hərf olmalıdır", test: (pw) => /[a-z]/.test(pw) },
  { id: "upper", label: "Böyük hərf (A-Z)", error: "Şifrədə böyük hərf olmalıdır", test: (pw) => /[A-Z]/.test(pw) },
  { id: "digit", label: "Rəqəm (0-9)", error: "Şifrədə rəqəm olmalıdır", test: (pw) => /[0-9]/.test(pw) },
  {
    id: "special",
    label: "Simvol (! . - _ @ # və s.)",
    error: "Şifrədə ən azı bir simvol olmalıdır (məs. ! . - _ @ #)",
    test: (pw) => SPECIAL_RE.test(pw),
  },
];

export function validatePasswordRules(pw: string): string | null {
  return PASSWORD_RULES.find((r) => !r.test(pw))?.error ?? null;
}
