# Impact review — Render build fix (devDependencies + start command)

- Date: 2026-12-03 · Base: `main` @ `4cab422` · Engine: impact-review/1
- Engine result: 2 changed files, 0 dependent edges, 0 entities.
- Blind spots: Vercel alias CORS coverage; Neon cold-start latency on the
  first request after a Render free-tier sleep.

## Root cause

Render sets `NODE_ENV=production` for the **build** as well as the runtime.
npm treats `NODE_ENV=production` as `--omit=dev`, so `npm ci` skipped every
devDependency — including `@nestjs/cli` (which provides `nest build`) and
`@types/*`. The build command therefore failed before producing `dist/`.

Evidence collected from the live service (`srv-dc8er3ei0phs73cet920`):

- All four deploys are `build_failed`, including `4cab422`.
- The production-only audit of `f73c30a`'s lockfile is exactly
  **3 low / 7 moderate / 11 high / 2 critical = 23**, matching the numbers in
  the failed build log. The full (dev+prod) audit of that commit is 41;
  current `main` is **0** in both modes.
- Reproduced locally: `NODE_ENV=production npm ci && npm run build` →
  `nest` missing / `@types/multer` errors. With `--include=dev` → exit 0,
  `dist/main.js` emitted, `found 0 vulnerabilities`.

## Changes

| # | File | Status | Why |
|---|------|--------|-----|
| 1 | `render.yaml` | modified | `buildCommand: npm ci --include=dev && npm run build`; `startCommand: npm run migration:run && npm run start:prod`; `DB_SYNCHRONIZE: false`; `autoDeployTrigger: commit`; `CORS_ORIGIN` fixed to the Vercel origin; removed the unused `ADMIN_*` prompts so **only `DATABASE_URL`** is prompted |
| 2 | service env (Render API) | live | Replaced the invalid 25-char `DATABASE_URL` with the Neon pooled URL; kept the generated `JWT_SECRET`; removed unused `ADMIN_*` |

## Why the URL in the frontend was wrong

Render appends a short suffix to the `onrender.com` hostname. The real URL is
`https://hr-management-api-jkds.onrender.com`, not
`https://hr-management-api.onrender.com` (the latter answers
`x-render-routing: no-server`). The frontend's `VITE_API_BASE_URL` must use
the suffixed hostname.

## Could break

1. **Build time/size** — devDependencies are now installed during the build.
   This is required by `nest build`; Render keeps the resulting
   `node_modules` for runtime, which also makes `migration:run` (ts-node)
   available.
2. **Migrations on every boot** — `migration:run` is idempotent; with one
   free instance there is no concurrent migration race. A failed migration
   stops the boot (fail fast) rather than serving a half-schema.
3. **CORS is pinned** to `https://grh-rh.vercel.app`. Opening the app through
   another alias (e.g. `hr-frontend-neon.vercel.app`) will fail CORS until
   that origin is added or the app moves to a single canonical domain.
4. **Blueprint sync** — the service is blueprint-managed; `render.yaml` now
   matches the live service settings so a future sync will not revert the
   fix.

## Verification

- Pristine clone of `main`: `NODE_ENV=production npm ci --include=dev` →
  `found 0 vulnerabilities`; `NODE_ENV=production npm run build` → exit 0,
  `dist/main.js` present.
- Migration lifecycle and production boot (`DB_SYNCHRONIZE=false`) were
  verified earlier against Docker Postgres and Neon.
- Live verification after deploy: health `GET /`, CORS preflight from
  `https://grh-rh.vercel.app`, admin login, authenticated CORS GET.

## Follow-ups

- Update the Vercel production env `VITE_API_BASE_URL` to
  `https://hr-management-api-jkds.onrender.com` and redeploy.
- Install the Vercel GitHub App and link `hmed82/HR_Management_Frontend`
  for automatic deploys from `main` (the project was CLI-deployed and has no
  Git link yet).
