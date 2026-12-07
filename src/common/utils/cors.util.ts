/**
 * Parses a CORS origin setting into the value expected by the `cors` package.
 *
 * Accepts a single origin (`https://app.example.com`), a comma-separated list
 * (`https://app.example.com,https://staging.example.com`) or `*`. Empty
 * entries are ignored so trailing commas are harmless.
 */
export function parseCorsOrigins(value: string | undefined): string | string[] {
  const origins = (value ?? '*')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0 || origins.includes('*')) return '*';

  const [first] = origins;
  if (origins.length === 1 && first) return first;
  return origins;
}
