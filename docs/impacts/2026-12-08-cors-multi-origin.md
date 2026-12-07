# Impact review — CORS allow-list for multiple frontend origins

- Date: 2026-12-08 · Base: `main` @ `1781f9a` · Engine: impact-review/1
- Engine result: 5 changed files, 2 dependent edges, 1 test file, 0 entities.
- Blind spots: the live preflight must be re-checked after the Render deploy
  (covered below).

## Change

`CORS_ORIGIN` may now contain one origin or a comma-separated list. The new
`parseCorsOrigins()` helper trims entries, drops blanks, and keeps `*` as a
wildcard. `main.ts` passes the parsed value to `enableCors`.

Both documented frontend hosts are allow-listed:

```
https://grh-rh.vercel.app,https://hr-frontend-neon.vercel.app
```

`render.yaml` and `.env.example` document the list form.

## Why

The Vercel project has two hostnames but CORS accepted only one, so the
second host loaded the UI and then failed every API call. The previous
workaround (307 redirect to the canonical host) can now be removed.

## Verification

- 11/11 Jest tests (new `cors.util.spec.ts`, 4 cases), build OK, lint 0 errors.
- Unit tests cover unset/empty, single origin, list with blanks, wildcard.

## Could break

- Nothing: a single origin behaves exactly as before (returns the same string).
- Credentials remain true and `*` is still rejected by env validation.
