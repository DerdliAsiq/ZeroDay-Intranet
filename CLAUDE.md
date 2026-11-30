# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

ZeroDay Intranet: a student-club intranet (tasks, submissions/grading, lesson schedule, admin panel). UI strings and README are in Azerbaijani/Turkish — keep new user-facing text in the same language as surrounding code.

## Commands

- `pnpm dev` — single process on http://localhost:3000 (`tsx watch server/_core/index.ts`); Vite runs as Express middleware (`server/_core/vite.ts`), there is no separate Vite server.
- Verification, in the order CI runs it (`.github/workflows/ci.yml`): `pnpm check` → `pnpm test` → `pnpm build`.
- Single test: `pnpm vitest run server/<name>.test.ts`. `pnpm test` is `vitest run` (no watch).
- `pnpm build` = `vite build` → `dist/public`, plus esbuild bundle of `server/_core/index.ts` → `dist/index.js` (`--packages=external`). `pnpm start` runs the bundle.
- `pnpm exam:template` regenerates `client/public/imtahan-sablon.docx`.
- `pnpm db:generate` after editing `drizzle/schema.ts`; `pnpm db:migrate` applies migrations. Never hand-edit `drizzle/meta/_journal.json` or snapshots. Note `pnpm db:push` is *not* `drizzle-kit push` — it runs generate + migrate.
- `pnpm format` — Prettier over the whole repo (not run in CI).
- Setup: copy `.env.example` → `.env` (`DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`). No `.env` is tracked.

## Testing gotchas

- `pnpm check` excludes `**/*.test.ts` (see `tsconfig.json`) — tests are not typechecked.
- Vitest only picks up `server/**/*.test.ts` / `*.spec.ts`; there are no frontend tests.
- Tests call `appRouter.createCaller(ctx)` directly with a hand-built `TrpcContext` and `vi.mock("./db", ...)`. No database is needed. **Adding a new `./db` import/call in `server/routers.ts` usually breaks existing test files** until their mocks export it too.

## Architecture

- **Backend:** Express 4 + tRPC 11 (superjson) + Drizzle ORM on Postgres (`pg`). Entry `server/_core/index.ts` sets security headers, `/api/health`, `/api/ready` (DB probe, 503 if down), `/robots.txt`, rate limiters (`server/_core/rateLimit.ts`, mounted on `/api/trpc` and keyed on login/register), the tRPC middleware, then Vite (dev) or static `dist/public` (prod). Admin is seeded on boot from `ADMIN_EMAIL`/`ADMIN_PASSWORD` (`ensureAdmin`).
- **All API procedures live in one file, `server/routers.ts`** (`auth`, `admin`, `specialties`, `dashboard`, `students`, `tasks`, `submissions`, `lessons`). All SQL lives in `server/db.ts`; routers never touch Drizzle directly. `AppRouter` type is imported by the client (`client/src/lib/trpc.ts`).
- **Procedure tiers** (`server/_core/trpc.ts`): `publicProcedure`, `protectedProcedure` (any logged-in user), `mentorProcedure` (mentor or admin), `adminProcedure`. Zod input errors are rewritten to friendly messages via `FRIENDLY_INPUT_MESSAGES` keyed by field name.
- **Auth** (`server/_core/auth.ts`): bcrypt passwords; HS256 JWT in cookie `app_session_id` (or `Bearer` header) carrying `{userId, sessionVersion}`. A token is only valid if the user is `approved` and `sessionVersion` matches — bump `sessionVersion` to revoke all sessions (done on password change and status change). Login accepts email or username.
- **Account lifecycle:** self-registration creates `student` with status `pending`; admin approves/rejects. Admin-created users are `approved` immediately. Email is optional (empty → `null`).
- **Specialty scoping** is the core authorization rule beyond roles: `scopeFor(user)` returns `undefined` for admin (everything), otherwise the user's specialty IDs (`[]` = sees nothing). Mentors have one specialty, students may have many. Tasks/lessons with `specialtyId = null` are "general" and visible to all scoped users. List functions in `db.ts` take a `specialtyIds` argument; mutations use `assertTaskScope`. Any new task/submission/lesson endpoint must apply this scoping.
- **Exams** live in `server/examRouter.ts` (mounted as `exams`), with DB-free logic (question validation, shuffling, the student view without `correct`, grading, IP rules) in `server/exams.ts`. Students start an attempt with a mentor-set access code (bcrypt hash in `exams.accessCodeHash`, never returned); `server/_core/examCodeGuard.ts` locks a student+exam pair after 5 wrong codes (in memory). Deadlines are enforced server-side (`deadlineAt` = min(start+duration, `closesAt`)); expired attempts are finalized lazily on the next `list`/`attempt`/`saveAnswer`/`results` call. Only choice questions exist — `single`/`multiple` with exactly 5 options (A–E, all-or-nothing scoring) and `true_false` (fixed options Doğru/Yanlış) — no open questions, so an attempt is final at submit. Questions are imported from Word via `exams.parseWord` (`server/examImport.ts`: zip-size guard, mammoth → HTML → line state machine; preview only, saving goes through `replaceQuestions`). The downloadable template `client/public/imtahan-sablon.docx` is generated from `server/examTemplate.ts` by `pnpm exam:template` — regenerate it after changing the template; a test parses the committed file. Result = percent of max score vs required `passPercent` (computed on read via `computeResult`, pass check in integer math); students see it immediately (`resultsMode: "immediate"`) or after the mentor announces (`manual` + `resultsVisible`), never per-question answers. `passPercent` locks once students could have seen results (`passPercentLocked`). Scope helpers (`scopeFor`, `assertSpecialtyScope`, `resolveCreateSpecialty`) are in `server/scope.ts`.
- **File submissions** are stored as base64 in `submissions.fileData` (text column, max 20 MB via `MAX_UPLOAD_BYTES` in `shared/const.ts`; Express JSON limit is 30 MB — sized for Render free 512 MB RAM, raise both together only on a bigger plan). File content is cleared once a submission is graded. Forbidden extensions are checked on every dot-segment of the filename.
- **Frontend:** React 19 + Vite 7 + Tailwind 4 + shadcn/ui. `pages/Home.tsx` is only the shell (sidebar, header, theme toggle, Ctrl+K palette) and shows `Login` when `useAuth()` has no user. Navigation is hash-based (`lib/useHashRoute.ts`, e.g. `#/imtahanlar/5`) — no router library, and never use `href="#..."` anchors (they change the route). Pages live in `pages/app/*` and each fetches its own data (the shared `dashboard` query is deduped by React Query); exam UI is in `components/exams/` (`ExamsStaff`, `ExamsStudent`) and user admin in `components/AdminUsers.tsx`. `Manage`, exams, admin and the command palette are `lazy()`-loaded from `Home.tsx`. Large uploads go through `lib/upload.ts` (XHR to `/api/trpc/<path>` with superjson, for progress) instead of the tRPC client. Aliases: `@/` → `client/src`, `@shared/` → `shared`.
- **Dark mode** works by redefining Tailwind's palette variables under `html.dark` in `client/src/index.css` (white → card color, slate scale inverted, light tints → dark tints) instead of `dark:` variants; always-dark regions (sidebar, hero, login logo, mobile backdrop) carry `theme-fixed` to keep the original palette. Use existing palette classes for new UI so both themes follow automatically.
- shadcn components depend on color tokens in `client/src/index.css` (`:root` + `@theme inline` mapping to `--color-popover`, `--color-accent`, etc.); without them popovers/command menus render transparent.

## Database / deploy

- Postgres is Supabase; deployed as one Render web service (`render.yaml`, start command `pnpm db:migrate && node dist/index.js`). Use the **Session pooler** URL (`postgres.<ref>@aws-0-<region>.pooler.supabase.com:5432`) — the direct `db.<ref>.supabase.co` host is IPv6-only and unreachable from Render. `DATABASE_URL` is set in the Render dashboard only.
- Drizzle tracks applied migrations in `drizzle.__drizzle_migrations` (`hash` = SHA-256 of the `.sql` file, `created_at` = that entry's `when` in `_journal.json`). If a migration is applied manually (e.g. via Supabase MCP), insert the tracking row too, or the boot-time `db:migrate` will re-apply it and fail.
- The Supabase MCP server is configured in the repo's `.mcp.json` and points at the live project — `execute_sql`/`apply_migration` there change the production database. Prefer the normal migration flow; treat MCP writes as deploys.

## Working agreement

- Never push without explicit permission ("izinsiz push yok"); local commits are fine.
- GitHub auth uses a user-level git credential store (`~/.config/git/credentials`, global `credential.helper`); `git push origin main` works without inline tokens. Never copy the token into repo files or repo-local git config.
