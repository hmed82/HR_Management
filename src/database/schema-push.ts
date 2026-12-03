import 'reflect-metadata';
import { config as loadDotEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import { envValidationSchema } from '@/config/env.validation';
import { Department } from '@/departments/entities/department.entity';
import { Employee } from '@/employees/entities/employee.entity';
import { TimeEntry } from '@/time-entries/entities/time-entry.entity';
import { User } from '@/users/entities/user.entity';

/**
 * One-off schema bootstrap for a fresh server database (Neon, Render
 * Postgres, ...). Creates every table/enum/index from the TypeORM entities.
 *
 * The running app refuses `DB_SYNCHRONIZE=true` under NODE_ENV=production, so
 * schema creation never happens implicitly behind the deployed API. Run this
 * script once per database instead:
 *
 *   DATABASE_URL="postgres://…" DB_SSL=true npm run db:push
 *
 * Idempotent in practice: re-running does nothing when tables already exist
 * only if `--if-not-exists` semantics hold; TypeORM's synchronize skips
 * existing tables but may alter columns. For repeated use, prefer migrations.
 */
async function push(): Promise<void> {
  loadDotEnv();

  const env = envValidationSchema.parse(process.env);

  if (env.DB_TYPE === 'sqlite') {
    console.error(
      'db:push targets server databases. SQLite creates its file automatically.',
    );
    process.exitCode = 1;
    return;
  }

  const dataSource = new DataSource({
    type: env.DB_TYPE,
    ...(env.DB_TYPE === 'postgres' && env.DATABASE_URL
      ? { url: env.DATABASE_URL }
      : {
          host: env.DB_HOST,
          port: env.DB_PORT,
          username: env.DB_USERNAME,
          password: env.DB_PASSWORD,
          database: env.DB_NAME,
        }),
    ssl: env.DB_SSL ? { rejectUnauthorized: false } : undefined,
    entities: [User, Employee, Department, TimeEntry],
    synchronize: true,
  });

  try {
    await dataSource.initialize();
    await dataSource.synchronize();
    console.log(`Schema pushed to ${env.DB_TYPE} database.`);
  } finally {
    await dataSource.destroy();
  }
}

void push();
