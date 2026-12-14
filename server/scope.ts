import { TRPCError } from "@trpc/server";
import { getUserSpecialtyIds } from "./db";

// İxtisas bazlı yetki ayrımı: tapşırıq, dərs və imtahan router'ları birlikdə istifadə edir.

export function isStaff(role: string) {
  return role === "admin" || role === "mentor";
}

// undefined = admin (bütün ixtisaslar), [] = ixtisas atanmamış (heçbir şey).
export async function scopeFor(user: {
  id: number;
  role: string;
}): Promise<number[] | undefined> {
  if (user.role === "admin") return undefined;
  return getUserSpecialtyIds(user.id);
}

export async function assertSpecialtyScope(
  user: { id: number; role: string },
  specialtyId: number | null,
  message = "Bu tapşırıq sizin ixtisasınıza aid deyil"
) {
  if (user.role === "admin") return;
  const ids = await getUserSpecialtyIds(user.id);
  if (
    ids.length === 0 ||
    (specialtyId !== null && !ids.includes(specialtyId))
  ) {
    throw new TRPCError({ code: "FORBIDDEN", message });
  }
}

export const assertTaskScope = (
  user: { id: number; role: string },
  taskSpecialtyId: number | null
) => assertSpecialtyScope(user, taskSpecialtyId);

// Yaradılan obyektin ixtisası: admin istədiyini (null = ümumi) seçir, mentor öz ixtisasına bağlanır.
export async function resolveCreateSpecialty(
  user: { id: number; role: string },
  requested: number | null | undefined
) {
  if (user.role === "admin") return requested ?? null;
  const ids = await getUserSpecialtyIds(user.id);
  if (ids.length === 0)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Sizə ixtisas təyin edilməyib",
    });
  return requested && ids.includes(requested) ? requested : ids[0];
}

const GENERAL_MSG =
  "Ümumi qeydi yalnız administrator və ya onu yaradan dəyişə bilər";

// Yazma əməliyyatları: ümumi (ixtisassız) qeydə yalnız admin və ya onu yaradan toxuna bilər;
// əks halda istənilən ixtisaslı mentor admin'in ümumi tapşırıq/dərs/imtahanını silə bilərdi.
export async function assertCanModify(
  user: { id: number; role: string },
  record: { specialtyId: number | null; createdBy: number | null },
  message?: string
) {
  if (user.role === "admin") return;
  if (record.specialtyId === null) {
    if (record.createdBy !== user.id)
      throw new TRPCError({ code: "FORBIDDEN", message: GENERAL_MSG });
    return;
  }
  await assertSpecialtyScope(user, record.specialtyId, message);
}

// Mentorun tələbə işinə (təhvil, imtahan cəhdi) baxması: ixtisaslı qeyddə ixtisas yoxlanır;
// ümumi qeyddə yalnız yaradan və ya tələbə ilə ortaq ixtisası olan mentor görür.
export async function canSeeStudentWork(
  user: { id: number; role: string },
  record: { specialtyId: number | null; createdBy: number | null } | undefined,
  studentSpecialtyIds: () => Promise<number[]>
): Promise<boolean> {
  if (user.role === "admin") return true;
  if (!record) return false;
  const mine = await getUserSpecialtyIds(user.id);
  if (record.specialtyId !== null) return mine.includes(record.specialtyId);
  if (record.createdBy === user.id) return true;
  const theirs = await studentSpecialtyIds();
  return mine.some(id => theirs.includes(id));
}
