# Impact review — employees statistics 500 on PostgreSQL

- Date: 2026-12-03 · Base: `main` @ `1ba4cc1` · Engine: impact-review/1
- Engine result: 2 changed files, 11 dependent edges, 2 test files, 0 entities.
- Blind spots: no automated test executed against PostgreSQL itself; the unit
  test pins the generated SQL instead (see Verification).

## Root cause

`GET /employees/stats/overview` returned HTTP 500 in production. The query
used integer literals against a boolean column:

```sql
SUM(CASE WHEN employee.isActive = 1 THEN 1 ELSE 0 END)
```

SQLite and MySQL map `true`/`false` to `1`/`0`, so this passed locally, but
PostgreSQL keeps `isActive` as a real `boolean` and rejects the comparison:

```
operator does not exist: boolean = integer
```

Verified directly against the production Neon database: the `= 1` form fails
and `= true` returns the expected count (23 active employees).

Impact on the app: the dashboard's "Employés — actifs / inactifs" card failed
to load for every user, while the rest of the dashboard (time-entry stats)
worked.

## Changes

| # | File | Status | Why |
|---|------|--------|-----|
| 1 | `src/employees/employees.service.ts` | modified | Compare `isActive` with `true` / `false` (valid on PostgreSQL, SQLite and MySQL) |
| 2 | `src/employees/employees.service.spec.ts` | modified | Regression test: generated SQL must use boolean literals, never `= 0/1`; also covers the stats mapping |

No API contract change: same route, same response shape, same values.

## Verification

- Backend build OK, lint 0 errors, 7/7 Jest tests (6 suites).
- Regression test fails if the query builder emits `isActive = 0/1`.
- Direct PostgreSQL check on Neon: `= true` → `{"active":"23"}`.
- After deploy: `GET /employees/stats/overview` must return 200 with
  `total`, `active`, `inactive`, `byDepartment`.

## Could break

- Nothing else reads this helper. The endpoint's JSON shape is unchanged, so
  the frontend dashboard needs no change.
