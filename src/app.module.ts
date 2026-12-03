import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';

import { envValidationSchema } from '@/config/env.validation';
import { AllExceptionsFilter } from '@/common/filters/all-exceptions.filter';
import { AppController } from '@/app.controller';
import { UsersModule } from '@/users/users.module';
import { AuthModule } from '@/auth/auth.module';
import { DepartmentsModule } from '@/departments/departments.module';
import { EmployeesModule } from '@/employees/employees.module';
import { TimeEntriesModule } from '@/time-entries/time-entries.module';

@Module({
  controllers: [AppController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Official recommended pattern: Standard Schema (Zod) via validationSchema
      validationSchema: envValidationSchema,
    }),

    // Baseline rate limit: 100 requests/minute per IP on every route.
    // Stricter per-route limits are applied with @Throttle on the auth
    // controller (brute-force surface).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const dbType = configService.get<string>('DB_TYPE');

        const synchronize = configService.get<boolean>('DB_SYNCHRONIZE');
        if (synchronize && configService.get('NODE_ENV') === 'production') {
          throw new Error(
            'DB_SYNCHRONIZE must be false in production. Use migrations instead.',
          );
        }

        // Managed databases (Neon, Render Postgres) require TLS; other
        // providers accept it too.
        const ssl = configService.get<boolean>('DB_SSL')
          ? { rejectUnauthorized: false }
          : undefined;

        // Common options for every database type
        const common = {
          autoLoadEntities: true,
          synchronize,
          logging: configService.get<boolean>('DB_LOGGING'),
          ...(ssl ? { ssl } : {}),
        };

        if (dbType === 'sqlite') {
          return {
            type: 'sqlite' as const,
            database: configService.get<string>('DB_DATABASE_FILE'),
            ...common,
          };
        }

        // Single connection string (managed providers), e.g. Neon's pooled
        // URL. Only honoured for Postgres, where it is the common format.
        const databaseUrl = configService.get<string>('DATABASE_URL');
        if (dbType === 'postgres' && databaseUrl) {
          return {
            type: 'postgres' as const,
            url: databaseUrl,
            ...common,
          };
        }

        // relational server databases (mysql / mariadb / postgres)
        return {
          type: dbType as 'mysql' | 'mariadb' | 'postgres',
          host: configService.get<string>('DB_HOST'),
          port: configService.get<number>('DB_PORT'),
          username: configService.get<string>('DB_USERNAME'),
          password: configService.get<string>('DB_PASSWORD'),
          database: configService.get<string>('DB_NAME'),
          ...common,
        };
      },
    }),

    UsersModule,
    AuthModule,
    DepartmentsModule,
    EmployeesModule,
    TimeEntriesModule,
  ],
  providers: [
    // Global catch-all exception filter (docs-recommended DI-friendly
    // registration; also applied in e2e tests that boot AppModule directly).
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Rate limiting. Registered in AppModule AFTER the imported modules, so
    // the guard order is JwtAuthGuard -> RolesGuard -> ThrottlerGuard.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
