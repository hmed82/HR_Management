# Impact review — CORS: allow the Authorization header

- Date: 2026-12-03 · Base: `main` @ `746ef17` · Engine: impact-review/1
- Engine result: 2 changed files, 0 dependent edges, 0 entities.
- Blind spots: any non-browser client that sends custom headers beyond
  `Content-Type` / `Accept` / `Authorization` (none known).

## Root cause

The live Render service did not set `CORS_ALLOWED_HEADERS`, so the code
default (`Content-Type,Accept`) was used. The browser preflight for every
authenticated request therefore failed:

```
Request header field authorization is not allowed by
Access-Control-Allow-Headers in preflight response.
```

Login (`POST /auth/login`, no `Authorization` header) succeeded, then
`/auth/me`, `/users/me`, both stats endpoints and every list request were
blocked. The live E2E reproduced this on all data routes.

The local `.env` already had `CORS_ALLOWED_HEADERS=Content-Type,Accept,Authorization`;
only the production default and the blueprint were wrong.

## Changes

| # | File | Status | Why |
|---|------|--------|-----|
| 1 | `src/config/env.validation.ts` | modified | Default allowed headers now include `Authorization` |
| 2 | `render.yaml` | modified | Explicit `CORS_ALLOWED_HEADERS` so the blueprint and the live service agree |

The Render service env is also updated with the explicit value. CORS stays
restricted to `https://grh-rh.vercel.app` with credentials enabled — no
wildcard is introduced.

## Verification

- Backend build, lint (0 errors), 6/6 Jest suites.
- Live preflight after deploy must return
  `access-control-allow-headers: Content-Type,Accept,Authorization`.
- Live E2E after deploy: dashboard stats, employees, services, time entries,
  users and profile all load; no CORS console errors; regular user still gets
  403 on admin routes.

## Could break

- Nothing client-side: `Authorization` is required by the existing API client
  for every authenticated call. The origin allow-list and credentials setting
  are unchanged.
