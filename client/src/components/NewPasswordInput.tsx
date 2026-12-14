import { useState } from "react";
import { Check, Circle, Eye, EyeOff, X } from "lucide-react";
import { PASSWORD_RULES } from "@shared/password";

export const isPasswordValid = (pw: string) =>
  PASSWORD_RULES.every(r => r.test(pw));

// Yeni şifrə + təkrarı: göstər/gizlət düyməsi, qaydaların canlı siyahısı və uyğunluq yoxlaması.
// `showErrors` true olanda (forma göndərilməyə çalışılanda) ödənməyən qaydalar qırmızı görünür.
export default function NewPasswordInput({
  value,
  onChange,
  confirm,
  onConfirmChange,
  showErrors = false,
  label = "Şifrə",
}: {
  value: string;
  onChange: (v: string) => void;
  confirm: string;
  onConfirmChange: (v: string) => void;
  showErrors?: boolean;
  label?: string;
}) {
  const [show, setShow] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== value;
  const matched = confirm.length > 0 && confirm === value;
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="relative">
        <input
          className="field pr-11"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          placeholder={label}
          aria-label={label}
          aria-describedby="password-rules"
          value={value}
          onChange={e => onChange(e.target.value)}
        />
        <button
          type="button"
          aria-label={show ? "Şifrəni gizlət" : "Şifrəni göstər"}
          onClick={() => setShow(!show)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
        >
          {show ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>

      <ul
        id="password-rules"
        className="grid grid-cols-1 gap-1.5 rounded-xl bg-slate-50 px-4 py-3 text-xs sm:grid-cols-2"
        aria-live="polite"
      >
        {PASSWORD_RULES.map(r => {
          const ok = r.test(value);
          const bad = !ok && showErrors;
          return (
            <li
              key={r.id}
              className={`flex items-center gap-2 ${ok ? "text-emerald-600" : bad ? "text-red-600" : "text-slate-500"}`}
            >
              {ok ? (
                <Check size={14} className="shrink-0" />
              ) : bad ? (
                <X size={14} className="shrink-0" />
              ) : (
                <Circle size={10} className="mx-0.5 shrink-0" />
              )}
              <span>{r.label}</span>
            </li>
          );
        })}
      </ul>

      <div>
        <input
          className={`field ${mismatch ? "!border-red-400" : matched ? "!border-emerald-400" : ""}`}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Şifrəni təkrar yazın"
          aria-label="Şifrəni təkrar yazın"
          value={confirm}
          onChange={e => onConfirmChange(e.target.value)}
        />
        {mismatch && (
          <p className="mt-1.5 text-xs font-semibold text-red-600">
            Şifrələr eyni deyil
          </p>
        )}
        {matched && (
          <p className="mt-1.5 text-xs font-semibold text-emerald-600">
            Şifrələr uyğundur ✓
          </p>
        )}
      </div>
    </div>
  );
}
