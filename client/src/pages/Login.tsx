import { useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import NewPasswordInput, {
  isPasswordValid,
} from "@/components/NewPasswordInput";
import { trpc } from "@/lib/trpc";

export default function Login() {
  const { login, loggingIn, loginError, register, registering, registerError } =
    useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [registered, setRegistered] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [pickError, setPickError] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [pwTried, setPwTried] = useState(false);
  const specialties = trpc.specialties.publicList.useQuery(undefined, {
    enabled: mode === "register",
  });
  const specialtyList = specialties.data ?? [];
  const togglePick = (id: number) => {
    setPickError(false);
    setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  };

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--app-bg)] p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-3">
          <div className="theme-fixed grid size-11 place-items-center rounded-xl bg-slate-950 text-emerald-400">
            <ShieldCheck size={22} />
          </div>
          <div>
            <b className="block text-slate-950">ZERO DAY</b>
            <span className="text-xs text-slate-500">STUDENT INTRANET</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-[0_8px_30px_rgba(15,23,42,.05)]">
          <p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-emerald-600">
            {mode === "login" ? "Secure access" : "New member"}
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950">
            {mode === "login" ? "Daxil ol" : "Qeydiyyat"}
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            {mode === "login"
              ? "Email və ya istifadəçi adını, sonra şifrəni yaz."
              : "Hesabını yarat, administrator təsdiqlədikdən sonra daxil ola bilərsən."}
          </p>

          {registered ? (
            <div className="mt-6 rounded-xl bg-emerald-50 p-4 text-sm leading-6 text-emerald-800">
              <p className="font-bold">Qeydiyyat qəbul edildi ✓</p>
              <p className="mt-1">
                Hesabın administratorun təsdiqini gözləyir. Təsdiqləndikdən
                sonra daxil ola bilərsən.
              </p>
              <button
                className="primary mt-4 w-full"
                onClick={() => {
                  setRegistered(false);
                  setMode("login");
                  setPassword("");
                  setConfirm("");
                  setPicked([]);
                  setPwTried(false);
                }}
              >
                Giriş ekranına dön
              </button>
            </div>
          ) : (
            <form
              className="mt-6 grid grid-cols-1 gap-3"
              onSubmit={e => {
                e.preventDefault();
                if (mode === "login") {
                  login(identifier.trim(), password);
                } else {
                  const pwOk =
                    isPasswordValid(password) && confirm === password;
                  const pickOk =
                    specialtyList.length === 0 || picked.length > 0;
                  setPwTried(!pwOk);
                  setPickError(!pickOk);
                  if (!pwOk || !pickOk) return;
                  register({
                    name: name.trim(),
                    username: username.trim(),
                    password,
                    email: email.trim() || undefined,
                    specialtyIds: picked,
                  })
                    .then(() => setRegistered(true))
                    .catch(() => undefined);
                }
              }}
            >
              {mode === "login" ? (
                <input
                  className="field"
                  required
                  placeholder="Email və ya istifadəçi adı"
                  aria-label="Email və ya istifadəçi adı"
                  value={identifier}
                  onChange={e => setIdentifier(e.target.value)}
                />
              ) : (
                <>
                  <input
                    className="field"
                    required
                    placeholder="Ad və soyad"
                    aria-label="Ad və soyad"
                    value={name}
                    onChange={e => setName(e.target.value)}
                  />
                  <input
                    className="field"
                    required
                    minLength={3}
                    maxLength={30}
                    placeholder="İstifadəçi adı"
                    aria-label="İstifadəçi adı"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                  />
                  <input
                    className="field"
                    type="email"
                    placeholder="Email (istəyə bağlı)"
                    aria-label="Email (istəyə bağlı)"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                  />
                </>
              )}
              {mode === "login" ? (
                <input
                  className="field"
                  type="password"
                  required
                  placeholder="Şifrə"
                  aria-label="Şifrə"
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />
              ) : (
                <NewPasswordInput
                  value={password}
                  onChange={setPassword}
                  confirm={confirm}
                  onConfirmChange={setConfirm}
                  showErrors={pwTried}
                  label="Şifrə yarat"
                />
              )}
              {mode === "register" &&
                pwTried &&
                confirm !== password &&
                confirm.length === 0 && (
                  <p className="-mt-1 text-xs font-semibold text-red-600">
                    Şifrəni təkrar yazın
                  </p>
                )}
              {mode === "register" && specialtyList.length > 0 && (
                <fieldset className="mt-1">
                  <legend className="text-sm font-semibold text-slate-700">
                    İxtisas seç
                  </legend>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Bir və ya bir neçə ixtisas seç. Sonradan ixtisasdan çıxmaq
                    olmur.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {specialtyList.map(s => {
                      const on = picked.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => togglePick(s.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-200 bg-slate-50 text-slate-600 hover:border-emerald-300"}`}
                        >
                          {on && <Check size={13} />}
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                  {pickError && (
                    <p className="mt-2 text-sm font-semibold text-red-600">
                      Ən azı bir ixtisas seçin
                    </p>
                  )}
                </fieldset>
              )}
              {loginError && (
                <p className="text-sm font-semibold text-red-600">
                  {loginError.message}
                </p>
              )}
              {registerError && (
                <p className="text-sm font-semibold text-red-600">
                  {registerError.message}
                </p>
              )}
              <button
                className="primary"
                type="submit"
                disabled={loggingIn || registering}
              >
                {loggingIn
                  ? "Daxil olunur..."
                  : registering
                    ? "Yaradılır..."
                    : mode === "login"
                      ? "Daxil ol"
                      : "Hesab yarat"}
              </button>
            </form>
          )}

          {!registered && (
            <button
              className="mt-4 w-full text-center text-sm font-semibold text-emerald-600 hover:underline"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setPassword("");
                setConfirm("");
                setPwTried(false);
              }}
            >
              {mode === "login"
                ? "Hesabın yoxdur? Qeydiyyatdan keç"
                : "Artıq hesabın var? Daxil ol"}
            </button>
          )}
          <p className="mt-6 text-center text-xs text-slate-400">
            Yalnız Zero Day üzvləri üçün
          </p>
        </div>
      </div>
    </main>
  );
}
