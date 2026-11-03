# PoC — SA-01: TOCTOU race on time-entry uniqueness

## Claim

`TimeEntriesService.create()` (and `bulkImport()`) enforce "one live entry per
(employeeId, date)" with a check-then-insert pattern. There is **no unique
database constraint** on `(employeeId, date)` — only the non-unique index added
on 2026-11-03 — so two concurrent requests can both pass the pre-check and both
insert. The `uniqueViolationToConflict` fallback in `create()` never fires
because no unique violation can occur.

## Code path

- Pre-check: `src/time-entries/services/time-entries.service.ts` — `create()`
  runs `createQueryBuilder('te')...andWhere('te.date = :date')...getOne()` then
  `this.timeEntryRepo.save(timeEntry)`.
- No constraint: `src/time-entries/entities/time-entry.entity.ts` —
  `@Index('IDX_time_entries_employeeId_date', ...)` is **non-unique** by design
  (unique would block re-creating a day whose entry was soft-deleted).
- Same pattern in `bulkImport()` (pre-check via `queryRunner.manager`), so two
  concurrent imports of overlapping rows can both commit.

## Reproduction (executed 2026-11-03)

```bash
cp db.sqlite /tmp/db.backup                      # safety
PORT=3178 node dist/main.js &                    # scratch instance
AT=$(curl -s -X POST http://localhost:3178/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@hr.local","password":"<local dev password>"}' \
  | jq -r .access_token)

# 6 identical creates in parallel:
printf '%s\n' 1 2 3 4 5 6 | xargs -P6 -I{} curl -s -o /dev/null -w "%{http_code}\n" \
  -X POST http://localhost:3178/time-entries \
  -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' \
  -d '{"employeeId":1,"date":"2099-09-09","clockIn":"08:00:00","clockOut":"17:00:00"}'

curl -s "http://localhost:3178/time-entries/employee/1?limit=100" \
  -H "Authorization: Bearer $AT" \
  | jq '[.data[] | select(.date=="2099-09-09")] | length'
```

## Observed output

```
3 201        <- three requests won the race
3 409        <- three lost it (pre-check saw the winner)
duplicate live rows for same (employeeId,date): 3
  entry id 38
  entry id 39
  entry id 40
```

**3 duplicate live rows** for the same `(employeeId, date)` — the documented
uniqueness guarantee (Notion doc §5.5, Plane doc v2) does not hold under
concurrency.

## Impact

Payroll-relevant clock data can be silently duplicated: stats inflate, exports
double-count a day. Requires ADMIN auth in the current API surface, and the
same hole is exploitable by racing `import/excel` batches or two HR operators
importing overlapping pointeuse exports simultaneously — a realistic scenario
for this product.

## Suggested fix direction (for the remediation plan, not applied)

1. Add a **partial unique index** where the driver supports it
   (`CREATE UNIQUE INDEX ... ON time_entries(employee_id, date) WHERE deleted_at IS NULL`
   — Postgres/MariaDB; SQLite supports partial indexes since 3.8), keeping
   service-level 409 mapping via the existing `uniqueViolationToConflict`
   fallback; or
2. wrap the pre-check + insert in a `SERIALIZABLE` transaction / use
   `INSERT ... WHERE NOT EXISTS` semantics; and
3. re-run the concurrent PoC after the fix — expected result: exactly one 201,
   five 409s, one live row.
