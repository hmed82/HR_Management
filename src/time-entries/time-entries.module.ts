import { Module } from '@nestjs/common';
import { TimeEntriesService } from '@/time-entries/services/time-entries.service';
import { ExcelParserService } from '@/time-entries/services/excel-parser.service';
import { TimeEntriesController } from '@/time-entries/time-entries.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MulterModule } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { TimeEntry } from '@/time-entries/entities/time-entry.entity';
import { EmployeesModule } from '@/employees/employees.module';
import { TimeEntryUniqueIndexInstaller } from '@/time-entries/time-entry-unique-index.installer';

@Module({
  imports: [
    TypeOrmModule.forFeature([TimeEntry]),
    EmployeesModule,
    // Enforce the upload size limit at the multipart parser level so an
    // oversized file is rejected while streaming, not after the request has
    // been fully buffered into memory (the controller re-checks as a
    // second line of defense).
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        limits: {
          fileSize: configService.get<number>('MAX_FILE_SIZE') ?? 10485760,
        },
      }),
    }),
  ],
  providers: [
    TimeEntriesService,
    ExcelParserService,
    TimeEntryUniqueIndexInstaller,
  ],
  controllers: [TimeEntriesController],
})
export class TimeEntriesModule {}
