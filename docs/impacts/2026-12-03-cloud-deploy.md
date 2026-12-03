# Impact review — Cloud deployment prep (Render + Neon)

- Date: 2026-12-03 · Base: working tree (pre-commit) · Engine: impact-review/1
- Engine result: 10 changed files, 16 dependent edges (seed/scripts → AppModule),
  0 entities.
- Blind spots: real Neon TLS handshake, Render cold-start behaviour, JWT
  rotation policy, `db:push` drift on schema changes.

## Changes

| # | File | Status | Why |
|---|------|--------|-----|
| 1 | `src/config/env.validation.ts` | modified | New `DB_SSL` (bool, default false) and `DATABASE_URL` (optional); `DATABASE_URL` makes the per-field `DB_*` credentials optional for Postgres |
| 2 | `src/app.module.ts` | modified | TypeORM factory accepts a single connection string for Postgres and passes `ssl: { rejectUnauthorized: false }` when `DB_SSL=true` |
| 3 | `src/app.controller.ts` | added | Public `GET /` health endpoint for Render health checks |
| 4 | `src/database/schema-push.ts` | added | One-off `npm run db:push` script: builds a DataSource from `envValidationSchema` + entities and runs `synchronize` outside the app (prod guard untouched) |
| 5 | `package.json` | modified | `pg` dependency, `@types/pg` dev dependency, `db:push` script |
| 6 | `render.yaml` | added | Render Blueprint: node 22, `npm ci && npm run build`, `start:prod`, health check `/`, generated `JWT_SECRET`, prompts for `DATABASE_URL` / `CORS_ORIGIN` |
| 7 | `README.md` | modified | `DATABASE_URL`/`DB_SSL` documented, free-tier deployment walkthrough |
| 8 | `src/main.ts`, `src/time-entries/time-entries.module.ts` | modified | Prettier reflow from `eslint --fix` (formatting only) |

## Impact

```mermaid
flowchart LR
  E[env schema] --> AM[AppModule TypeORM factory]
  AM -->|url / ssl| PG[(postgres: Neon, Render)]
  AM --> SEED[seed.ts]
  E --> PUSH[schema-push.ts] --> PG
  AC[AppController GET /] --> PUB[@Public]
  RY[render.yaml] --> RENDER[Render web service]
  RENDER --> PG
  FE[frontend Vercel] -->|CORS_ORIGIN| RENDER
```

## Could break

1. **Connection modes** — `DATABASE_URL` (single string) and the split
   `DB_HOST/PORT/...` variables both still work; the string wins for Postgres
   only, so MySQL/MariaDB deploys are unaffected. SQLite path untouched.
2. **TLS** — `DB_SSL=true` passes `ssl: { rejectUnauthorized: false }`, which is
   what Neon/RDS-style managed hosts need without shipping a CA bundle. A
   strict-pinning requirement would need a `DB_SSL_CA` variable later.
3. **Schema bootstrap** — the deployed API still refuses `DB_SYNCHRONIZE=true`
   in production. `db:push` is the only sanctioned way to create the schema;
   it runs `synchronize` outside the app so the production guard stays intact.
   Re-running it against an existing schema may alter columns (documented in
   the script header) — treat it as one-shot per environment.
4. **Health route** — `@Public()` under the global `JwtAuthGuard`, same
   mechanism as the auth endpoints. Returns `{ status: 'ok' }`; used by
   Render's health check.
5. **Render blueprint** — `sync: false` values (`DATABASE_URL`,
   `CORS_ORIGIN`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`) are never guessed; the
   dashboard prompts for them on apply. `JWT_SECRET` is generated once and
   survives restarts.
6. **Swagger stays dev-only** — verified live: production boot returns 404 on
   `/api`, `GET /` and `POST /auth/login` work against a real Postgres
   (dockerised, via `DATABASE_URL`).
7. **CORS** — unchanged behaviour; deployment just needs the exact Vercel
   origin. Wildcard + credentials still rejected at bootstrap.

## Tests that cover this change

- `npm run build` — clean.
- `npm run lint` — 0 errors (3 pre-existing `no-unsafe-argument` warnings in
  `time-entries.service.ts`).
- `npm test` — 6/6 jest suites pass.
- Live Postgres 16 in Docker: `db:push` created 4 tables, `seed` created the
  admin, `node dist/main.js` in production mode served `GET /` 200,
  `POST /auth/login` 201, `/api` 404.

## Blind spots

- Not yet exercised against real Neon TLS (no account credentials here);
  verified TLS logic compiles and the flag plumbing is identical to the
  dockerised path.
- Render free-tier sleep/wake behaviour and Blueprint apply are user-side
  steps.
- No migration framework yet: future entity changes need a new `db:push` run
  (one-shot) or real migrations before recurring deploys.
