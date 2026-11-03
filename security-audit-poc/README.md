# security-audit-poc/

Proof-of-concept material for the security audit of 2026-11-03.

Nothing here modifies application source. Scripts hit a **locally booted,
scratch-port instance over a backed-up copy of the dev DB** (restored
byte-identical afterwards).

## Contents

| PoC | Finding | Method | Result |
|---|---|---|---|
| `race-duplicate-timeentry.md` | SA-01 — TOCTOU race on time-entry uniqueness | 6 concurrent identical `POST /time-entries` against local instance | **3 duplicate live rows** created (3×201 + 3×409) |

## Reproduction environment used

- app: `PORT=3178 node dist/main.js` (working tree, post C1–C3 fixes)
- DB: `db.sqlite` backed up to `/tmp` before, md5-verified restore after
- auth: seeded admin (`ADMIN_EMAIL`/`ADMIN_PASSWORD` from local `.env`)
