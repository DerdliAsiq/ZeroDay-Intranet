import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "@shared/const";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import type { TrpcContext } from "./context";
import { prepareAudit } from "../audit";

const FRIENDLY_INPUT_MESSAGES: Record<string, string> = {
  email: "Düzgün email ünvanı daxil edin",
  password: "Şifrə 10-128 simvol olmalıdır",
  next: "Yeni şifrə 10-128 simvol olmalıdır",
  username: "İstifadəçi adı 3-30 simvol olmalıdır",
  name: "Ad və soyad daxil edin",
  identifier: "Email və ya istifadəçi adı daxil edin",
  code: "İmtahan şifrəsi 6-64 simvol olmalıdır",
  url: "Link http:// və ya https:// ilə başlamalıdır",
};

// Eyni sahə adı fərqli qaydalarla işlədilən prosedurlar (məs. login'də şifrə qaydası yoxlanmır).
const FRIENDLY_BY_PROCEDURE: Record<string, Record<string, string>> = {
  "auth.login": { password: "Şifrəni daxil edin" },
  "exams.start": { code: "İmtahan şifrəsini daxil edin" },
  "badges.create": {
    name: "Rozet adı 2-40 simvol olmalıdır",
    image: "Şəkil çox böyükdür",
  },
  "badges.setImage": { image: "Şəkil çox böyükdür" },
};

export function friendlyInputMessage(
  error: unknown,
  path?: string
): string | null {
  if (error instanceof ZodError && error.issues.length > 0) {
    const issue = error.issues[0];
    const field = String(issue.path[0] ?? "");
    const specific = path ? FRIENDLY_BY_PROCEDURE[path]?.[field] : undefined;
    return (
      specific ??
      FRIENDLY_INPUT_MESSAGES[field] ??
      "Daxil etdiyiniz məlumatları yoxlayın"
    );
  }
  return null;
}

export const INTERNAL_ERR_MSG =
  "Server xətası baş verdi — bir az sonra yenidən cəhd edin";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error, path }) {
    const message = friendlyInputMessage(error.cause, path);
    if (message) return { ...shape, message };
    // Gözlənilməz xətanın mətni (məs. "Failed query: select ... params: ...") istifadəçiyə getmir.
    if (
      error.code === "INTERNAL_SERVER_ERROR" &&
      process.env.NODE_ENV === "production"
    ) {
      const { stack: _stack, ...data } = shape.data;
      return { ...shape, message: INTERNAL_ERR_MSG, data };
    }
    return shape;
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

// Heyətin (admin, mentor) hər uğurlu dəyişikliyi jurnala yazılır.
const auditStaff = t.middleware(async opts => {
  const { user, req } = opts.ctx;
  if (opts.type !== "mutation" || !user || user.role === "student")
    return opts.next();
  const record = await prepareAudit(
    opts.path,
    await opts.getRawInput(),
    user,
    req.ip
  );
  const result = await opts.next();
  if (result.ok) await record();
  return result;
});

export const protectedProcedure = t.procedure.use(requireUser).use(auditStaff);

export const adminProcedure = t.procedure
  .use(
    t.middleware(async opts => {
      const { ctx, next } = opts;

      if (!ctx.user || ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
      }

      return next({
        ctx: {
          ...ctx,
          user: ctx.user,
        },
      });
    })
  )
  .use(auditStaff);

export const mentorProcedure = t.procedure
  .use(
    t.middleware(async opts => {
      const { ctx, next } = opts;

      if (
        !ctx.user ||
        (ctx.user.role !== "admin" && ctx.user.role !== "mentor")
      ) {
        throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
      }

      return next({
        ctx: {
          ...ctx,
          user: ctx.user,
        },
      });
    })
  )
  .use(auditStaff);
