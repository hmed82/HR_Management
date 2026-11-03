import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { TimeEntry } from '@/time-entries/entities/time-entry.entity';
import { CreateTimeEntryDto } from '@/time-entries/dto/create-time-entry.dto';
import { UpdateTimeEntryDto } from '@/time-entries/dto/update-time-entry.dto';
import { determineStatusFromClocks } from '@/time-entries/utils/time-entry.utils';
import {
  PaginateQuery,
  paginate,
  Paginated,
  FilterOperator,
} from 'nestjs-paginate';
import { EmployeesService } from '@/employees/employees.service';
import { BulkImportResult } from '@/time-entries/interfaces/bulk-import-result.interface';
import { TimeEntryStatistics } from '@/time-entries/interfaces/time-entry-statistics.interface';
import { uniqueViolationToConflict } from '@/common/utils/db-errors.util';
import { TimeEntryStatus } from '@/time-entries/enum/time-entry-status.enum';
import { AsyncMutex } from '@/common/utils/mutex.util';

@Injectable()
export class TimeEntriesService {
  private readonly logger = new Logger(TimeEntriesService.name);

  /**
   * Serializes write operations. On SQLite, TypeORM shares a single
   * connection: a failed concurrent save() (unique-constraint violation)
   * rolls back whatever is open on that connection and can silently drop
   * another request's committed insert. Serializing writes removes that
   * crossfire; on server databases it is redundant but harmless.
   */
  private readonly writeMutex = new AsyncMutex();

  constructor(
    @InjectRepository(TimeEntry)
    private readonly timeEntryRepo: Repository<TimeEntry>,
    private readonly employeesService: EmployeesService,
    private readonly dataSource: DataSource,
  ) {}

  async create(createTimeEntryDto: CreateTimeEntryDto): Promise<TimeEntry> {
    return this.writeMutex.runExclusive(async () => {
      const { employeeId, date, clockIn, clockOut } = createTimeEntryDto;

      // Verify employee exists
      await this.employeesService.findById(employeeId);

      // Check for duplicate entry on same date (soft-deleted rows are excluded
      // automatically, so their slot is free for re-use). Date params must be
      // plain 'YYYY-MM-DD' strings — Date objects are bound with a time
      // component and miss the stored text values.
      const existingEntry = await this.timeEntryRepo
        .createQueryBuilder('te')
        .where('te.employeeId = :employeeId', { employeeId })
        .andWhere('te.date = :date', { date })
        .getOne();

      if (existingEntry) {
        throw new ConflictException(
          `Time entry already exists for employee ${employeeId} on ${date}`,
        );
      }

      // Determine status based on clock times
      const status = determineStatusFromClocks(clockIn, clockOut);

      const timeEntry = this.timeEntryRepo.create({
        employeeId,
        date: new Date(date),
        clockIn,
        clockOut,
        status,
      });

      try {
        return await this.timeEntryRepo.save(timeEntry);
      } catch (error) {
        // A cross-process request may have inserted the same (employee, date)
        // after our pre-check (the partial unique index catches it).
        throw (
          uniqueViolationToConflict(
            error,
            `Time entry already exists for employee ${employeeId} on ${date}`,
          ) ?? error
        );
      }
    });
  }

  async bulkImport(
    timeEntries: CreateTimeEntryDto[],
  ): Promise<BulkImportResult> {
    // The transaction below runs BEGIN/ROLLBACK on the shared sqlite
    // connection — it must not overlap any other write, so it goes through
    // the same write mutex as the single-row operations.
    return this.writeMutex.runExclusive(() =>
      this.bulkImportTransactional(timeEntries),
    );
  }

  private async bulkImportTransactional(
    timeEntries: CreateTimeEntryDto[],
  ): Promise<BulkImportResult> {
    const result: BulkImportResult = {
      total: timeEntries.length,
      imported: 0,
      failed: 0,
      errors: [],
    };

    // All-or-nothing: any failing row rolls back the whole batch so there is
    // never a partial import. Errors are collected and reported per row.
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      for (const dto of timeEntries) {
        // Check if employee exists
        await this.employeesService.findById(dto.employeeId);

        // Check for duplicates (soft-deleted rows are excluded automatically,
        // so their slot is free for re-use); date compared as plain string
        const existing = await queryRunner.manager
          .getRepository(TimeEntry)
          .createQueryBuilder('te')
          .where('te.employeeId = :employeeId', { employeeId: dto.employeeId })
          .andWhere('te.date = :date', { date: dto.date })
          .getOne();

        if (existing) {
          throw new Error(
            `Duplicate entry for employee ${dto.employeeId} on ${dto.date}`,
          );
        }

        // Create entry
        const status = determineStatusFromClocks(dto.clockIn, dto.clockOut);
        const timeEntry = queryRunner.manager.create(TimeEntry, {
          employeeId: dto.employeeId,
          date: new Date(dto.date),
          clockIn: dto.clockIn,
          clockOut: dto.clockOut,
          status,
        });

        await queryRunner.manager.save(timeEntry);
        result.imported++;
      }

      await queryRunner.commitTransaction();
      this.logger.log(`Bulk import completed: ${result.imported} imported`);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      this.logger.error(
        'Bulk import rolled back',
        error instanceof Error ? error.stack : undefined,
      );

      // Find which row caused the failure for a helpful error message
      const failingRow = timeEntries[result.imported] ?? null;
      result.failed = timeEntries.length;
      result.errors.push({
        employeeId: failingRow?.employeeId ?? null,
        date: failingRow?.date ?? null,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new BadRequestException({
        message: 'Bulk import failed: no rows were imported',
        ...result,
      });
    } finally {
      await queryRunner.release();
    }

    return result;
  }

  async findAll(query: PaginateQuery): Promise<Paginated<TimeEntry>> {
    const queryBuilder = this.timeEntryRepo
      .createQueryBuilder('timeEntry')
      .leftJoinAndSelect('timeEntry.employee', 'employee')
      .where('timeEntry.deletedAt IS NULL');

    return paginate(query, queryBuilder, {
      sortableColumns: [
        'id',
        'employeeId',
        'date',
        'clockIn',
        'clockOut',
        'createdAt',
      ],
      searchableColumns: ['employeeId'],
      filterableColumns: {
        employeeId: [FilterOperator.EQ],
        date: [FilterOperator.EQ, FilterOperator.GTE, FilterOperator.LTE],
        status: [FilterOperator.EQ],
      },
      defaultSortBy: [['date', 'DESC']],
      defaultLimit: 20,
      maxLimit: 200,
    } as any);
  }

  async findById(id: number): Promise<TimeEntry> {
    const timeEntry = await this.timeEntryRepo.findOne({
      where: { id },
      relations: ['employee'],
    });

    if (!timeEntry) {
      throw new NotFoundException(`TimeEntry with ID ${id} not found`);
    }

    return timeEntry;
  }

  async findByEmployeeId(
    employeeId: number,
    query: PaginateQuery,
  ): Promise<Paginated<TimeEntry>> {
    // Verify employee exists
    await this.employeesService.findById(employeeId);

    const queryBuilder = this.timeEntryRepo
      .createQueryBuilder('timeEntry')
      .where('timeEntry.employeeId = :employeeId', { employeeId })
      .andWhere('timeEntry.deletedAt IS NULL');

    return paginate(query, queryBuilder, {
      sortableColumns: ['id', 'date', 'clockIn', 'clockOut', 'createdAt'],
      filterableColumns: {
        date: [FilterOperator.EQ, FilterOperator.GTE, FilterOperator.LTE],
        status: [FilterOperator.EQ],
      },
      defaultSortBy: [['date', 'DESC']],
      defaultLimit: 20,
      maxLimit: 200,
    } as any);
  }

  async update(
    id: number,
    updateTimeEntryDto: UpdateTimeEntryDto,
  ): Promise<TimeEntry> {
    return this.writeMutex.runExclusive(async () => {
      const existingTimeEntry = await this.findById(id);

      // If employee is being changed, verify new employee exists
      if (
        updateTimeEntryDto.employeeId &&
        updateTimeEntryDto.employeeId !== existingTimeEntry.employeeId
      ) {
        await this.employeesService.findById(updateTimeEntryDto.employeeId);
      }

      // Re-check duplicates among live rows whenever the (employeeId, date)
      // pair is affected — including a date-only change, which previously
      // slipped through and could create a duplicate the non-unique index
      // does not catch. The date is compared as a plain 'YYYY-MM-DD' string.
      if (updateTimeEntryDto.employeeId || updateTimeEntryDto.date) {
        const resultEmployeeId =
          updateTimeEntryDto.employeeId ?? existingTimeEntry.employeeId;
        const resultDate =
          updateTimeEntryDto.date ?? this.toPlainDate(existingTimeEntry.date);

        const duplicate = await this.timeEntryRepo
          .createQueryBuilder('te')
          .where('te.employeeId = :employeeId', {
            employeeId: resultEmployeeId,
          })
          .andWhere('te.date = :date', { date: resultDate })
          .getOne();

        if (duplicate && duplicate.id !== id) {
          throw new ConflictException(
            'Time entry already exists for this employee on this date',
          );
        }
      }

      // Merge updates
      const mergedTimeEntry = this.timeEntryRepo.merge(
        existingTimeEntry,
        updateTimeEntryDto,
      );

      // Recalculate status
      mergedTimeEntry.status = determineStatusFromClocks(
        mergedTimeEntry.clockIn,
        mergedTimeEntry.clockOut,
      );

      try {
        return await this.timeEntryRepo.save(mergedTimeEntry);
      } catch (error) {
        // A cross-process request may have inserted a conflicting row after
        // our pre-check (the partial unique index catches it).
        throw (
          uniqueViolationToConflict(
            error,
            'Time entry already exists for this employee on this date',
          ) ?? error
        );
      }
    });
  }

  /** Normalizes a stored date to the plain 'YYYY-MM-DD' form used in queries. */
  private toPlainDate(date: Date | string): string {
    if (typeof date === 'string') return date.slice(0, 10);
    return date.toISOString().slice(0, 10);
  }

  async delete(id: number): Promise<void> {
    return this.writeMutex.runExclusive(async () => {
      const existingTimeEntry = await this.findById(id);
      await this.timeEntryRepo.softRemove(existingTimeEntry);
      this.logger.log(`Time entry ${id} deleted successfully`);
    });
  }

  async bulkDelete(ids: number[]): Promise<{
    deleted: number;
    failed: number;
    errors: string[];
  }> {
    const result = {
      deleted: 0,
      failed: 0,
      errors: [] as string[],
    };

    for (const id of ids) {
      try {
        await this.delete(id);
        result.deleted++;
      } catch (error) {
        result.failed++;
        result.errors.push(
          `ID ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    this.logger.log(
      `Bulk delete completed: ${result.deleted} deleted, ${result.failed} failed`,
    );
    return result;
  }

  async getStatistics(): Promise<TimeEntryStatistics> {
    // Get total count
    const total = await this.timeEntryRepo.count({ withDeleted: false });

    // Get count by status
    const byStatus = await this.timeEntryRepo
      .createQueryBuilder('te')
      .select('te.status', 'status')
      .addSelect('COUNT(te.id)', 'count')
      .where('te.deletedAt IS NULL') // ignore soft-deleted entries
      .groupBy('te.status')
      .getRawMany();

    return {
      total,
      byStatus: (
        byStatus as Array<{
          status: TimeEntryStatus | null;
          count: string | number | null;
        }>
      ).map((item) => ({
        status: item.status ?? TimeEntryStatus.INCOMPLETE,
        count: parseInt(String(item.count ?? ''), 10) || 0,
      })),
    };
  }

  async findByDateRange(
    startDate: string,
    endDate: string,
    query: PaginateQuery,
  ): Promise<Paginated<TimeEntry>> {
    const queryBuilder = this.timeEntryRepo
      .createQueryBuilder('timeEntry')
      .leftJoinAndSelect('timeEntry.employee', 'employee')
      .where('timeEntry.date >= :startDate', { startDate })
      .andWhere('timeEntry.date <= :endDate', { endDate })
      .andWhere('timeEntry.deletedAt IS NULL');

    return paginate(query, queryBuilder, {
      sortableColumns: ['id', 'date', 'employeeId', 'clockIn', 'clockOut'],
      filterableColumns: {
        employeeId: [FilterOperator.EQ],
        status: [FilterOperator.EQ],
      },
      defaultSortBy: [['date', 'DESC']],
      defaultLimit: 20,
      maxLimit: 200,
    } as any);
  }
}
