import {
  createAuditEntry,
  getBadgeAwardById,
  getBadgeById,
  getExamById,
  getLessonById,
  getResourceById,
  getSubmissionById,
  getTaskById,
  getUserById,
  listSpecialties,
} from "./db";

// Admin və mentorun uğurlu dəyişiklikləri. Girişdən yalnız bu sahələr yazılır:
// şifrə, imtahan şifrəsi, suallar, fayl və rəy mətni heç vaxt jurnala düşməməlidir.
const SAFE_FIELDS = [
  "id",
  "userId",
  "name",
  "title",
  "role",
  "status",
  "grade",
  "scores",
  "specialtyId",
  "specialtyIds",
  "visible",
  "presentIds",
  "badgeId",
  "studentId",
];
// Heç nəyi dəyişməyən mutasiyalar (yalnız önizləmə).
const IGNORED = new Set(["exams.parseWord"]);

type Input = Record<string, unknown>;

// Giriş hələ yoxlanmayıb (sxemdən kənar açar da buradadır): yalnız kiçik, sadə dəyər yazılır.
// shortcut: icazəli adda artıq açar istifadəçinin öz qeydində görünə bilər; lazım olsa,
// hər əməliyyat üçün ayrıca sahə siyahısı.
const isSmall = (v: unknown) =>
  v === null ||
  typeof v === "number" ||
  typeof v === "boolean" ||
  (typeof v === "string" && v.length <= 240) ||
  (Array.isArray(v) && v.length <= 5000 && v.every(Number.isFinite));

const positiveId = (v: unknown) =>
  Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;

// Rozet: "Tələbə — Rozet". Vermədə id-lər girişdədir, geri almada isə rozet qeydindən oxunur.
async function badgeTarget(path: string, input: Input) {
  let studentId = positiveId(input.studentId);
  let badgeId = positiveId(input.badgeId);
  const id = positiveId(input.id);
  if (path === "badges.remove" || path === "badges.setImage")
    return id ? ((await getBadgeById(id))?.name ?? null) : null;
  if (path === "badges.revoke" && id) {
    const award = await getBadgeAwardById(id);
    studentId = award?.studentId ?? null;
    badgeId = award?.badgeId ?? null;
  }
  if (!studentId || !badgeId) return null;
  const [student, badge] = await Promise.all([
    getUserById(studentId),
    getBadgeById(badgeId),
  ]);
  return `${student?.name ?? "?"} — ${badge?.name ?? "?"}`;
}

// Silinməzdən əvvəl oxunur ki, jurnalda nömrə yox, ad qalsın.
async function targetName(path: string, input: Input) {
  const [group] = path.split(".");
  if (group === "badges") return badgeTarget(path, input);
  const id = Number(input.userId ?? input.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  if (group === "admin" || path === "specialties.setForUser") {
    const user = await getUserById(id);
    return user?.name ?? null;
  }
  if (group === "specialties")
    return (await listSpecialties()).find(s => s.id === id)?.name ?? null;
  if (group === "tasks") return (await getTaskById(id))?.title ?? null;
  if (group === "lessons") return (await getLessonById(id))?.title ?? null;
  if (group === "exams") return (await getExamById(id))?.title ?? null;
  if (group === "resources") return (await getResourceById(id))?.title ?? null;
  if (group === "submissions") {
    const sub = await getSubmissionById(id);
    if (!sub) return null;
    const [student, task] = await Promise.all([
      getUserById(sub.studentId),
      getTaskById(sub.taskId),
    ]);
    return `${student?.name ?? "?"} — ${task?.title ?? "?"}`;
  }
  return null;
}

// Mutasiyadan əvvəl çağırılır; qaytardığı funksiya uğurdan sonra jurnala yazır.
// Jurnal xətası əməliyyatı dayandırmır.
export async function prepareAudit(
  path: string,
  rawInput: unknown,
  actor: { id: number; name: string | null },
  ip: string | undefined
) {
  if (IGNORED.has(path)) return async () => {};
  const input = (
    rawInput && typeof rawInput === "object" ? rawInput : {}
  ) as Input;
  const detail = Object.fromEntries(
    SAFE_FIELDS.filter(key => isSmall(input[key])).map(key => [key, input[key]])
  );
  let target: string | null = null;
  try {
    target = await targetName(path, input);
  } catch (error) {
    console.error("[audit] target lookup failed", error);
  }
  return async () => {
    try {
      await createAuditEntry({
        actorId: actor.id,
        actorName: actor.name ?? `#${actor.id}`,
        action: path,
        target,
        detail,
        ip: ip ?? null,
      });
    } catch (error) {
      console.error("[audit] write failed", error);
    }
  };
}
