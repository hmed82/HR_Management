import 'reflect-metadata';
import { config as loadDotEnv } from 'dotenv';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { envValidationSchema } from '../config/env.validation';
import { Department } from '../departments/entities/department.entity';
import { Employee } from '../employees/entities/employee.entity';
import { TimeEntry } from '../time-entries/entities/time-entry.entity';
import { User } from '../users/entities/user.entity';

/**
 * DataSource options for the TypeORM CLI (`migration:generate|run|revert|show`)
 * and for the migrations themselves. Uses the same zod validation as the app,
 * so a deployment is configured exactly once.
 *
 * Relative imports only: the CLI runs this file outside the Nest module
 * system, where the `@/` alias is not registered.
 */
export function buildDataSourceOptions(env = process.env): DataSourceOptions {
  loadDotEnv();
  const parsed = envValidationSchema.parse(env);

  if (parsed.DB_TYPE === 'sqlite') {
    return {
      type: 'sqlite',
      database: parsed.DB_DATABASE_FILE,
      entities: [User, Employee, Department, TimeEntry],
      migrations: [__dirname + '/migrations/*{.ts,.js}'],
      migrationsRun: false,
      synchronize: false,
      logging: false,
    };
  }

  return {
    type: parsed.DB_TYPE,
    ...(parsed.DB_TYPE === 'postgres' && parsed.DATABASE_URL
      ? { url: parsed.DATABASE_URL }
      : {
          host: parsed.DB_HOST,
          port: parsed.DB_PORT,
          username: parsed.DB_USERNAME,
          password: parsed.DB_PASSWORD,
          database: parsed.DB_NAME,
        }),
    ssl: parsed.DB_SSL ? { rejectUnauthorized: false } : undefined,
    entities: [User, Employee, Department, TimeEntry],
    migrations: [__dirname + '/migrations/*{.ts,.js}'],
    migrationsRun: false,
    synchronize: false,
    logging: false,
  };
}

/**
 * Default export consumed by `typeorm -d`. An un-initialized instance does
 * not open a connection; the CLI drives `initialize()`/`destroy()` itself.
 */
export default new DataSource(buildDataSourceOptions());
