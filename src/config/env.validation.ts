import { z } from 'zod';

const ENVIRONMENTS = ['development', 'production', 'test'] as const;
const SERVER_DB_TYPES = ['mysql', 'postgres', 'mariadb'] as const;
const DB_TYPES = [...SERVER_DB_TYPES, 'sqlite'] as const;

/**
 * Coerces an env var to boolean ('true'/'1' → true, 'false'/'0' → false),
 * falling back to the default when unset (or empty).
 */
const booleanWithDefault = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (value === true || value === 'true' || value === 1 || value === '1')
      return true;
    if (value === false || value === 'false' || value === 0 || value === '0')
      return false;
    return value;
  }, z.boolean().default(defaultValue));

/**
 * Coerces an env var string to number ('3005' → 3005), falling back to the
 * default when unset (or empty). Non-numeric values pass through so z.number()
 * rejects them.
 */
const numberWithDefault = (defaultValue: number) =>
  z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    const coerced = Number(value);
    return Number.isNaN(coerced) ? value : coerced;
  }, z.number().default(defaultValue));

/**
 * Environment variable validation schema for ConfigModule (Standard Schema /
 * Zod, the approach recommended by @nestjs/config docs). Unknown variables are
 * preserved (loose object). Validation fails at bootstrap if required variables
 * are missing.
 */
export const envValidationSchema = z
  .looseObject({
    NODE_ENV: z.enum(ENVIRONMENTS).default('development'),

    // Required only when DB_TYPE is a server database (mysql / mariadb / postgres):
    // enforced below via superRefine.
    DB_TYPE: z.enum(DB_TYPES),
    DB_HOST: z.string().default('localhost'),
    DB_PORT: numberWithDefault(3306),
    DB_USERNAME: z.string().optional(),
    DB_PASSWORD: z.string().optional(),
    DB_NAME: z.string().optional(),
    DB_DATABASE_FILE: z.string().default('db.sqlite'),
    DB_SYNCHRONIZE: booleanWithDefault(false),
    DB_LOGGING: booleanWithDefault(false),
    // TLS for server databases. Managed providers (Neon, Render Postgres)
    // require it; set DB_SSL=true for them.
    DB_SSL: booleanWithDefault(false),
    // Single connection string (managed providers). When set together with
    // DB_TYPE=postgres it replaces the individual DB_HOST/... variables.
    DATABASE_URL: z.string().optional(),

    PORT: numberWithDefault(3000).pipe(z.number().min(0).max(65535)),

    CORS_ORIGIN: z.string().default('*'),
    CORS_METHODS: z.string().default('GET,HEAD,PUT,PATCH,POST,DELETE'),
    CORS_ALLOWED_HEADERS: z
      .string()
      .default('Content-Type,Accept,Authorization'),
    CORS_CREDENTIALS: booleanWithDefault(true),
    CORS_MAX_AGE: numberWithDefault(3600),

    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN: z.string().default('3600s'),
    BCRYPT_SALT_ROUNDS: numberWithDefault(10).pipe(z.number().min(10).max(31)),
    MAX_FILE_SIZE: numberWithDefault(10485760),
    ALLOWED_MIME_TYPES: z
      .string()
      .default(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel',
      ),
  })
  .superRefine((env, ctx) => {
    // Browsers reject credentialed wildcard CORS — fail fast at bootstrap
    // instead of shipping a misconfiguration that silently breaks clients.
    if (env.CORS_ORIGIN === '*' && env.CORS_CREDENTIALS) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGIN'],
        message:
          "CORS_ORIGIN cannot be '*' when CORS_CREDENTIALS is true — use an explicit origin.",
      });
    }

    if (!(SERVER_DB_TYPES as readonly string[]).includes(env.DB_TYPE)) return;

    // A full connection string replaces the individual DB_* credentials.
    if (env.DB_TYPE === 'postgres' && env.DATABASE_URL) return;

    for (const key of ['DB_USERNAME', 'DB_PASSWORD', 'DB_NAME'] as const) {
      if (env[key] === undefined || env[key] === '') {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `"${key}" is required when DB_TYPE is one of: ${SERVER_DB_TYPES.join(', ')}`,
        });
      }
    }
  });
