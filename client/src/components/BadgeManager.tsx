import { useState } from "react";
import { toast } from "sonner";
import { BADGE_COLORS, BADGE_SHAPES, type BadgeColor } from "@shared/badges";
import { useAuth } from "@/_core/hooks/useAuth";
import BadgeIcon, { badgeImageUrl } from "@/components/BadgeIcon";
import ConfirmButton from "@/components/ConfirmButton";
import { Card, SkeletonLines } from "@/components/Panel";
import { fileToBadgePng } from "@/lib/badgeImage";
import { trpc } from "@/lib/trpc";

const COLOR_LABELS: Record<BadgeColor, string> = {
  emerald: "Yaşıl",
  blue: "Mavi",
  amber: "Sarı",
  rose: "Qırmızı",
  violet: "Bənövşəyi",
  slate: "Boz",
};
const SHAPE_LABELS: Record<(typeof BADGE_SHAPES)[number], string> = {
  star: "Ulduz",
  shield: "Qalxan",
  bolt: "İldırım",
  flag: "Bayraq",
  target: "Hədəf",
  key: "Açar",
};
const EMPTY = {
  name: "",
  description: "",
  mode: "preset" as "preset" | "image",
  color: "emerald" as BadgeColor,
  shape: "star" as (typeof BADGE_SHAPES)[number],
  specialtyId: null as number | null,
};
const FILE_ACCEPT = "image/png,image/jpeg,image/webp";

// Mentor/admin paneli: seçilmiş tələbəyə rozet vermək və rozet çeşidlərini idarə etmək.
export default function BadgeManager({
  studentId,
}: {
  studentId: number | null;
}) {
  const isAdmin = useAuth().user?.role === "admin";
  const utils = trpc.useUtils();
  const types = trpc.badges.list.useQuery();
  const held = trpc.badges.forStudent.useQuery(
    { studentId: studentId ?? 0 },
    { enabled: studentId !== null }
  );
  const specialties = trpc.specialties.list.useQuery(undefined, {
    enabled: isAdmin,
  });
  const [form, setForm] = useState(EMPTY);
  // Seçilmiş və 256×256 PNG-yə çevrilmiş şəkil; fileKey faylı seçicini sıfırlayır.
  const [image, setImage] = useState<string | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [pick, setPick] = useState("");

  const onError = (e: { message: string }) => toast.error(e.message);
  const done = (message: string, after?: () => void) => () => {
    toast.success(message);
    after?.();
    utils.badges.invalidate();
  };
  const create = trpc.badges.create.useMutation({
    onSuccess: done("Rozet çeşidi əlavə olundu", () => {
      setForm(EMPTY);
      setImage(null);
      setFileKey(k => k + 1);
    }),
    onError,
  });
  const remove = trpc.badges.remove.useMutation({
    onSuccess: done("Rozet çeşidi silindi"),
    onError,
  });
  const setBadgeImage = trpc.badges.setImage.useMutation({
    onSuccess: done("Rozet görseli yeniləndi"),
    onError,
  });
  const award = trpc.badges.award.useMutation({
    onSuccess: done("Rozet verildi", () => setPick("")),
    onError,
  });
  const revoke = trpc.badges.revoke.useMutation({
    onSuccess: done("Rozet geri alındı"),
    onError,
  });

  // Faylı brauzerdə PNG-yə çevirir; xəta olarsa mesaj göstərir.
  const convert = async (file: File | undefined) => {
    if (!file) return null;
    try {
      return await fileToBadgePng(file);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Şəkil işlənmədi");
      return null;
    }
  };

  const heldIds = new Set((held.data ?? []).map(b => b.badgeId));
  const available = (types.data ?? []).filter(t => !heldIds.has(t.id));
  const imageMode = form.mode === "image";

  return (
    <Card className="mb-5 p-6">
      <h3 className="font-bold">Rozetlər</h3>

      {studentId === null ? (
        <p className="mt-3 text-sm text-slate-500">
          Rozet vermək üçün yuxarıdan tələbə seçin.
        </p>
      ) : (
        <div className="mt-4">
          <p className="text-xs font-semibold text-slate-500">
            Tələbənin rozetləri
          </p>
          {held.isError ? (
            <p className="mt-2 text-sm text-rose-600">{held.error.message}</p>
          ) : !held.data ? (
            <SkeletonLines rows={1} />
          ) : held.data.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">Hələ rozeti yoxdur.</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-3">
              {held.data.map(b => (
                <li
                  key={b.id}
                  className="flex items-center gap-3 rounded-xl bg-slate-50 p-3"
                >
                  <BadgeIcon
                    color={b.color}
                    shape={b.shape}
                    name={b.name}
                    size={36}
                    imageUrl={badgeImageUrl(
                      b.badgeId,
                      b.hasImage,
                      b.imageUpdatedAt
                    )}
                  />
                  <span className="text-sm font-semibold">{b.name}</span>
                  <ConfirmButton
                    className="text-xs font-semibold text-rose-600"
                    confirmText="Bəli, geri alınsın"
                    pending={revoke.isPending}
                    pendingText="Alınır..."
                    onConfirm={() => revoke.mutate({ id: b.id })}
                  >
                    Geri al
                  </ConfirmButton>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <select
              className="field max-w-xs"
              aria-label="Rozet seçin"
              value={pick}
              onChange={e => setPick(e.target.value)}
            >
              <option value="">Rozet seçin</option>
              {available.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              className="primary"
              disabled={!pick || award.isPending}
              onClick={() => award.mutate({ badgeId: Number(pick), studentId })}
            >
              {award.isPending ? "Verilir..." : "Rozet ver"}
            </button>
          </div>
        </div>
      )}

      <div className="mt-6 border-t border-slate-100 pt-5">
        <p className="text-xs font-semibold text-slate-500">Rozet çeşidləri</p>
        {types.isError ? (
          <p className="mt-2 text-sm text-rose-600">{types.error.message}</p>
        ) : !types.data ? (
          <SkeletonLines rows={2} />
        ) : types.data.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            Hələ rozet çeşidi yoxdur. Aşağıdan yarada bilərsiniz.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {types.data.map(t => (
              <li
                key={t.id}
                className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3"
              >
                <BadgeIcon
                  color={t.color}
                  shape={t.shape}
                  name={t.name}
                  size={36}
                  imageUrl={badgeImageUrl(t.id, t.hasImage, t.imageUpdatedAt)}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{t.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {t.description || "Açıqlama yoxdur"} · {t.awardCount}{" "}
                    tələbədə
                  </p>
                </div>
                <label className="cursor-pointer text-xs font-semibold text-emerald-600 focus-within:underline">
                  Görseli dəyiş
                  <input
                    type="file"
                    accept={FILE_ACCEPT}
                    className="sr-only"
                    disabled={setBadgeImage.isPending}
                    onChange={async e => {
                      const input = e.currentTarget;
                      const png = await convert(input.files?.[0]);
                      input.value = "";
                      if (png) setBadgeImage.mutate({ id: t.id, image: png });
                    }}
                  />
                </label>
                {t.hasImage && (
                  <button
                    type="button"
                    className="text-xs font-semibold text-slate-500"
                    disabled={setBadgeImage.isPending}
                    onClick={() =>
                      setBadgeImage.mutate({ id: t.id, image: null })
                    }
                  >
                    Hazır şəklə qayıt
                  </button>
                )}
                <ConfirmButton
                  className="text-xs font-semibold text-rose-600"
                  confirmText={
                    t.awardCount > 0
                      ? `Bəli, ${t.awardCount} tələbədən də silinsin`
                      : "Bəli, silinsin"
                  }
                  pending={remove.isPending}
                  onConfirm={() => remove.mutate({ id: t.id })}
                >
                  Sil
                </ConfirmButton>
              </li>
            ))}
          </ul>
        )}

        <form
          className="mt-5 space-y-3 rounded-xl border border-slate-200 p-4"
          onSubmit={e => {
            e.preventDefault();
            create.mutate({
              name: form.name,
              description: form.description || undefined,
              ...(imageMode && image
                ? { image }
                : { color: form.color, shape: form.shape }),
              specialtyId: isAdmin ? form.specialtyId : undefined,
            });
          }}
        >
          <p className="text-sm font-bold">Yeni rozet çeşidi</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              className="field"
              placeholder="Ad (məs. Ayın tələbəsi)"
              aria-label="Rozet adı"
              maxLength={40}
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
            />
            <input
              className="field"
              placeholder="Qısa açıqlama (istəyə bağlı)"
              aria-label="Rozet açıqlaması"
              maxLength={200}
              value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label="Rozet görünüşü"
          >
            {(
              [
                ["preset", "Hazır şəkil"],
                ["image", "Öz şəklim"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={form.mode === mode}
                onClick={() => setForm({ ...form, mode })}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold ${form.mode === mode ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {imageMode ? (
            <div className="space-y-2">
              <input
                key={fileKey}
                type="file"
                accept={FILE_ACCEPT}
                aria-label="Rozet şəkli"
                className="field"
                onChange={async e => {
                  setImage(await convert(e.currentTarget.files?.[0]));
                }}
              />
              <p className="text-xs text-slate-500">
                PNG, JPG və ya WebP. Şəkil 256×256-ya sığdırılır (şəffaf PNG
                tövsiyə olunur), kəsilmir.
              </p>
            </div>
          ) : (
            <>
              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Rəng"
              >
                {(Object.keys(BADGE_COLORS) as BadgeColor[]).map(c => (
                  <button
                    key={c}
                    type="button"
                    title={COLOR_LABELS[c]}
                    aria-label={COLOR_LABELS[c]}
                    aria-pressed={form.color === c}
                    onClick={() => setForm({ ...form, color: c })}
                    style={{ background: BADGE_COLORS[c] }}
                    className={`size-8 rounded-full ${form.color === c ? "ring-2 ring-slate-900 ring-offset-2" : ""}`}
                  />
                ))}
              </div>
              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Şəkil"
              >
                {BADGE_SHAPES.map(s => (
                  <button
                    key={s}
                    type="button"
                    title={SHAPE_LABELS[s]}
                    aria-label={SHAPE_LABELS[s]}
                    aria-pressed={form.shape === s}
                    onClick={() => setForm({ ...form, shape: s })}
                    className={`rounded-full ${form.shape === s ? "ring-2 ring-slate-900 ring-offset-2" : "opacity-60"}`}
                  >
                    <BadgeIcon
                      color={form.color}
                      shape={s}
                      name={SHAPE_LABELS[s]}
                      size={36}
                    />
                  </button>
                ))}
              </div>
            </>
          )}
          {isAdmin && (
            <select
              className="field max-w-xs"
              aria-label="İxtisas"
              value={form.specialtyId ?? ""}
              onChange={e =>
                setForm({
                  ...form,
                  specialtyId: e.target.value ? Number(e.target.value) : null,
                })
              }
            >
              <option value="">Ümumi (hamı üçün)</option>
              {(specialties.data ?? []).map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <BadgeIcon
              color={form.color}
              shape={form.shape}
              name={form.name || "Önizləmə"}
              size={56}
              imageUrl={imageMode && image ? image : undefined}
            />
            <button
              className="primary"
              disabled={
                form.name.trim().length < 2 ||
                (imageMode && !image) ||
                create.isPending
              }
            >
              {create.isPending ? "Əlavə olunur..." : "Çeşid əlavə et"}
            </button>
          </div>
        </form>
      </div>
    </Card>
  );
}
