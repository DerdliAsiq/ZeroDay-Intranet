# AGENTS.md

## Verification (order used by CI)
- `pnpm check` → `pnpm test` → `pnpm build` (`.github/workflows/ci.yml` runs exactly this on push/PR).
- Single test: `pnpm vitest run server/<name>.test.ts` — `pnpm test` is `vitest run` (no watch).
- `pnpm check` excludes `**/*.test.ts` (`tsconfig.json`); tests are not typechecked.
- Vitest only includes `server/**/*.test.ts` / `*.spec.ts`; there are no frontend tests. Server tests `vi.mock("./db", ...)` — adding a DB call in `server/routers.ts` usually requires updating mocks in existing `server/*.test.ts` files or they fail.

## Runtime / build
- One process only: `server/_core/index.ts` serves both `/api/trpc` and the static frontend. Dev uses Vite middleware inside Express (`server/_core/vite.ts`) via `pnpm dev` (`tsx watch server/_core/index.ts`) — there is no separate Vite dev server.
- `pnpm build` = `vite build` → `dist/public` plus esbuild bundle of `server/_core/index.ts` → `dist/index.js` (`--packages=external`); `pnpm start` runs that bundle.

## Database / migrations
- Postgres is Supabase. The direct host (`db.<ref>.supabase.co`) is IPv6-only and unreachable from Render; use **Session pooler** (`postgres.<ref>@aws-0-<region>.pooler.supabase.com:5432`). `DATABASE_URL` is `sync: false` in `render.yaml` — set it in the Render dashboard, never commit it.
- Schema source is `drizzle/schema.ts`. After editing it run `pnpm db:generate`; do not hand-edit `drizzle/meta/_journal.json` or snapshots.
- Drizzle records applied migrations in `drizzle.__drizzle_migrations`: `hash` = SHA-256 of the `.sql` file contents, `created_at` = that entry's `when` from `_journal.json`. If a migration is applied through Supabase MCP, also insert that tracking row — otherwise Render's boot-time `pnpm db:migrate` re-applies it and fails.
- No `.env` is tracked; copy `.env.example`. `pnpm test` needs no database (all DB access is mocked). Supabase MCP lives in `~/.config/opencode/opencode.json` (global, not in this repo).

## UI gotcha
- shadcn components depend on color tokens in `client/src/index.css` (`:root` + `@theme inline` mapping to `--color-popover`, `--color-accent`, etc.). Without them popovers/command menus render transparent.

## Working agreement
- Do not push without explicit permission; local commits are fine. The user has repeatedly asked for "izinsiz push yok".
- GitHub auth uses a user-level git credential store (`~/.config/git/credentials`, global `credential.helper`); `git push origin main` works without inline tokens. Never copy the token into repo files or repo-local git config.
