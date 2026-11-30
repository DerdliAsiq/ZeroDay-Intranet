import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import type { TrpcContext } from "./context";

const FRIENDLY_INPUT_MESSAGES: Record<string, string> = {
  email: "Düzgün email ünvanı daxil edin",
  password: "Şifrə ən az 10 simvol olmalıdır",
  username: "İstifadəçi adı 3-30 simvol olmalıdır",
  name: "Ad və soyad daxil edin",
  identifier: "Email və ya istifadəçi adı daxil edin",
};

export function friendlyInputMessage(error: unknown): string | null {
  if (error instanceof ZodError && error.issues.length > 0) {
    const issue = error.issues[0];
    const field = String(issue.path[0] ?? "");
    return FRIENDLY_INPUT_MESSAGES[field] ?? "Daxil etdiyiniz məlumatları yoxlayın";
  }
  return null;
}

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    const message = friendlyInputMessage(error.cause);
    return message ? { ...shape, message } : shape;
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

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);

export const mentorProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || (ctx.user.role !== 'admin' && ctx.user.role !== 'mentor')) {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
