# Impact review — Migrations, demo data, dependency audit cleanup

- Date: 2026-12-03 · Base: working tree (pre-commit) · Engine: impact-review/1
- Engine result: 9 changed files, 7 dependent edges, 0 entities.
- Blind spots: MySQL/MariaDB migration parity, concurrent deploys running
  `migration:run` at once, demo-data volume growth on Neon.

## Changes

| # | File | Status | Why |
|---|------|--------|-----|
| 1 | `src/database/data-source.ts` | added | Standalone TypeORM CLI DataSource built from the same zod env schema; relative imports so the CLI needs no alias registration |
| 2 | `src/database/migrations/1700000000000-InitSchema.ts` | added | Initial schema: 4 tables, FKs, index, plus the partial unique index `UX_time_entries_employee_date_live` (postgres/sqlite only) that previously existed only as runtime DDL |
| 3 | `src/database/seed-demo.ts` | added | `npm run seed:demo`: deterministic demo dataset — 5 departments, 28 employees, 60 days of weekend-aware time entries (~756) with an 85/10/5 COMPLETE/INCOMPLETE/INVALID mix, 2 non-admin accounts (`Demo1234`); refuses to run when employees exist unless `DEMO_FORCE=1` |
| 4 | `src/database/schema-push.ts` | deleted | Superseded by migrations; `db:push` script removed to keep one sanctioned schema path |
| 5 | `package.json` | modified | `migration:generate/run/revert/show`, `seed:demo`; overrides resolve every npm audit finding (41 → 0) |
| 6 | `render.yaml` | modified | `startCommand` runs `npm run migration:run` before boot; region `virginia` (colocated with Neon us-east-1) |
| 7 | `README.md` | modified | Deployment walkthrough now uses `migration:run`; documents the generate/commit/run workflow |
| 8 | `.env.deploy` (gitignored) | local | Neon pooled URL for ops scripts |

## Impact

```mermaid
flowchart LR
  DS[data-source.ts] --> CLI[typeorm CLI]
  CLI --> M[InitSchema migration]
  M --> PG[(Neon / Render Postgres)]
  SD[seed-demo.ts] --> PG
  RY[render.yaml] -->|migration:run on boot| PG
  OVR[package.json overrides] --> AUD[npm audit: 0 findings]
```

## Could break

1. **One schema path** — migrations are the only sanctioned way to create a
   server-DB schema; `db:push` is gone. SQLite (dev/test) still uses
   `DB_SYNCHRONIZE=true` outside production, unchanged.
2. **Neon was reset and re-migrated** — the DB had only the seeded admin
   (created earlier via db:push). Tables were dropped, `InitSchema` applied
   through the migration runner (bookkeeping row present), admin re-seeded,
   demo data generated: 3 users / 5 departments / 28 employees / 756 entries.
3. **Partial unique index now in the migration** — fresh databases get it
   from `InitSchema`; the runtime installer keeps running `IF NOT EXISTS`
   and stays as a safety net for pre-migration databases (e.g. existing
   installs migrated in-place).
4. **Render applies migrations on boot** — `migration:run` is idempotent
   (no pending = no-op). Concurrent deploys could race on the migrations
   table; Render deploys one instance at a time, so this is acceptable for
   the free tier.
5. **Dependency overrides** — `node-gyp@13`, `tar@8.1.0`,
   `brace-expansion@1.1.22`, `uuid@11.1.1` (under exceljs), `glob@15`,
   `minimatch@11`. Verified: jest suites, ExcelJS write/read round-trip,
   sqlite boot, Postgres migration + boot. `npm audit` reports **0**
   vulnerabilities (was 41: 3 critical, 20 high).
6. **Demo determinism** — fixed PRNG seed (20261203) reproduces the same
   dataset; e-mails are de-duplicated against existing rows; the script is
   transactional and refuses to overwrite non-empty databases.
7. **Seed scripts vs unique e-mails** — `seed:demo` creates Sarah/Karim with
   soft-delete-safe e-mails; re-running skips existing users.

## Tests that cover this change

- `npm run build`, `npm run lint` (0 errors), `npm test` — 6/6.
- Docker Postgres 16: `migration:run` → `migration:show` shows `[X]`;
  `migration:revert` returns to an empty schema; re-run recreates 5 tables;
  production-mode boot (`DB_SYNCHRONIZE=false`) serves `GET /` 200 and
  admin login 201.
- Demo data verified through the live API: `/employees` pagination with
  department join, `/time-entries/stats/overview` (621/96/39 by status),
  `/departments/employee-count`; demo `user` account gets 200 on employees
  and 403 on `/users`.
- Neon: migration applied, `migration:show` `[X]`, counts 3/5/28/756.

## Blind spots

- Migrations are generated for the Postgres dialect; MySQL/MariaDB deploys
  would need dialect-specific migration files (out of scope — deployment
  is Postgres).
- The `pick` helper removed; lint clean.
- Future entity changes must generate a new migration before deploy,
  otherwise Render boot runs nothing new (safe, no drift error).
