import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';

/**
 * Creates a PARTIAL unique index on (employeeId, date) for live rows only
 * (deletedAt IS NULL), so the "one live entry per employee per day" guarantee
 * also holds under concurrent requests, while soft-deleted rows keep freeing
 * their (employeeId, date) slot for re-use.
 *
 * Driver support:
 * - sqlite / postgres: partial indexes supported -> index created here.
 * - mysql / mariadb: partial indexes do NOT exist -> skipped; uniqueness
 *   among live rows remains a service-level check with a known race window.
 */
@Injectable()
export class TimeEntryUniqueIndexInstaller implements OnApplicationBootstrap {
  private readonly logger = new Logger(TimeEntryUniqueIndexInstaller.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const dbType = this.configService.get<string>('DB_TYPE');

    if (dbType !== 'sqlite' && dbType !== 'postgres') {
      this.logger.warn(
        `Partial unique index for time entries not supported on "${dbType}"; ` +
          'uniqueness among live rows is only enforced at service level.',
      );
      return;
    }

    await this.dataSource.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UX_time_entries_employee_date_live"
       ON "time_entries" ("employeeId", "date")
       WHERE "deletedAt" IS NULL`,
    );
    this.logger.log(
      'Partial unique index UX_time_entries_employee_date_live ensured',
    );
  }
}
