import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { CreateTimeEntryDto } from '@/time-entries/dto/create-time-entry.dto';

@Injectable()
export class ExcelParserService {
  private readonly logger = new Logger(ExcelParserService.name);

  /**
   * Parse Excel file from pointeuse and extract time entries
   * Expected format:
   * | Employee ID | Date       | Clock In | Clock Out |
   * | 1           | 2025-10-22 | 08:30:00 | 17:30:00  |
   */
  async parseExcelFile(buffer: Buffer): Promise<CreateTimeEntryDto[]> {
    try {
      // Read the workbook from buffer
      const workbook = new ExcelJS.Workbook();

      try {
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
      } catch {
        throw new BadRequestException('Not a valid Excel (.xlsx) file');
      }

      // Get the first sheet
      const worksheet = workbook.worksheets[0];
      if (!worksheet) {
        throw new BadRequestException('Excel file is empty or has no sheets');
      }

      const rawData: Array<Record<string, unknown>> = [];
      const headerRow = worksheet.getRow(1);
      const headers = headerRow.values as (string | null | undefined)[];

      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return; // skip header
        const rowObj: Record<string, unknown> = {};
        headers.forEach((h, cellIndex) => {
          if (!h) return;
          rowObj[String(h)] = row.getCell(cellIndex).value;
        });
        rawData.push(rowObj);
      });

      if (rawData.length === 0) {
        throw new BadRequestException('Excel file contains no data rows');
      }

      // Cap the row count: each row becomes several queries inside one
      // transaction during the bulk import, so an unbounded sheet is an
      // easy memory/connection-exhaustion vector.
      const MAX_ROWS = 10000;
      if (rawData.length > MAX_ROWS) {
        throw new BadRequestException(
          `Excel file contains too many rows (${rawData.length}). Maximum is ${MAX_ROWS} rows per import.`,
        );
      }

      this.logger.log(`Parsing ${rawData.length} rows from Excel file`);

      // Parse and validate each row
      const timeEntries: CreateTimeEntryDto[] = [];
      const errors: string[] = [];

      for (let i = 0; i < rawData.length; i++) {
        const row = rawData[i];
        const rowNumber = i + 2; // +2 because Excel rows start at 1 and we have a header

        try {
          const entry = this.parseRow(row);
          timeEntries.push(entry);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          errors.push(`Row ${rowNumber}: ${message}`);
        }
      }

      // If there are any errors, throw them all at once
      if (errors.length > 0) {
        throw new BadRequestException({
          message: 'Excel file contains invalid data',
          errors,
        });
      }

      this.logger.log(`Successfully parsed ${timeEntries.length} time entries`);
      return timeEntries;
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(
        'Failed to parse Excel file',
        error instanceof Error ? error.stack : undefined,
      );
      const message = error instanceof Error ? error.message : String(error);
      throw new BadRequestException(`Failed to parse Excel file: ${message}`);
    }
  }

  /**
   * Parse a single row from the Excel file
   */
  private parseRow(row: Record<string, unknown>): CreateTimeEntryDto {
    // Support multiple column name variations (case-insensitive)
    const employeeId = this.extractValue(row, [
      'Employee ID',
      'EmployeeID',
      'employee_id',
      'ID',
    ]);
    const date = this.extractValue(row, ['Date', 'date', 'DATE']);
    const clockIn = this.extractValue(row, [
      'Clock In',
      'ClockIn',
      'clock_in',
      'Check In',
    ]);
    const clockOut = this.extractValue(row, [
      'Clock Out',
      'ClockOut',
      'clock_out',
      'Check Out',
    ]);

    // Validate required fields
    if (!employeeId) {
      throw new Error('Employee ID is required');
    }
    if (!date) {
      throw new Error('Date is required');
    }
    if (!clockIn) {
      throw new Error('Clock In time is required');
    }

    // Parse and validate employee ID
    const parsedEmployeeId = parseInt(employeeId, 10);
    if (isNaN(parsedEmployeeId) || parsedEmployeeId <= 0) {
      throw new Error(`Invalid Employee ID: ${employeeId}`);
    }

    // Validate and format date
    const formattedDate = this.parseAndValidateDate(date);

    // Validate and format times
    const formattedClockIn = this.parseAndValidateTime(clockIn, 'Clock In');
    const formattedClockOut = clockOut
      ? this.parseAndValidateTime(clockOut, 'Clock Out')
      : undefined;

    // Validate that clock out is after clock in
    if (formattedClockOut) {
      this.validateTimeOrder(formattedClockIn, formattedClockOut);
    }

    return {
      employeeId: parsedEmployeeId,
      date: formattedDate,
      clockIn: formattedClockIn,
      clockOut: formattedClockOut,
    };
  }

  /**
   * Extract value from row using multiple possible column names
   */
  private extractValue(
    row: Record<string, unknown>,
    possibleNames: string[],
  ): string | null {
    // Convert a cell value (string | number | Date | etc.) to its string form
    const asText = (value: unknown): string | null => {
      if (value === undefined || value === null) return null;
      if (typeof value === 'string')
        return value.trim() === '' ? null : value.trim();
      if (typeof value === 'number') return String(value);
      if (typeof value === 'boolean') return String(value);
      if (value instanceof Date) return value.toISOString();
      return null;
    };

    for (const name of possibleNames) {
      // Try exact match
      const exact = asText(row[name]);
      if (exact !== null) {
        return exact;
      }

      // Try case-insensitive match
      const keys = Object.keys(row);
      const matchingKey = keys.find(
        (key) => key.toLowerCase() === name.toLowerCase(),
      );
      if (matchingKey) {
        const matched = asText(row[matchingKey]);
        if (matched !== null) {
          return matched;
        }
      }
    }
    return null;
  }

  /**
   * Parse and validate date in various formats
   */
  private parseAndValidateDate(dateStr: string): string {
    // Remove any extra whitespace
    dateStr = dateStr.trim();

    // Try to parse common date formats
    let parsedDate: Date | null = null;

    // ISO format: YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      parsedDate = new Date(dateStr);
    }
    // DD/MM/YYYY
    else if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) {
      const [day, month, year] = dateStr.split('/');
      parsedDate = new Date(`${year}-${month}-${day}`);
    }
    // MM/DD/YYYY
    else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateStr)) {
      parsedDate = new Date(dateStr);
    }
    // DD-MM-YYYY
    else if (/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
      const [day, month, year] = dateStr.split('-');
      parsedDate = new Date(`${year}-${month}-${day}`);
    }

    if (!parsedDate || isNaN(parsedDate.getTime())) {
      throw new Error(
        `Invalid date format: ${dateStr}. Expected YYYY-MM-DD, DD/MM/YYYY, or MM/DD/YYYY`,
      );
    }

    // Return in ISO format (YYYY-MM-DD)
    return parsedDate.toISOString().split('T')[0];
  }

  /**
   * Parse and validate time in HH:mm:ss format
   */
  private parseAndValidateTime(timeStr: string, fieldName: string): string {
    timeStr = timeStr.trim();

    // Support HH:mm:ss or HH:mm formats
    let formattedTime: string;

    if (/^\d{1,2}:\d{2}:\d{2}$/.test(timeStr)) {
      // Already in HH:mm:ss format
      formattedTime = timeStr;
    } else if (/^\d{1,2}:\d{2}$/.test(timeStr)) {
      // HH:mm format, add :00 for seconds
      formattedTime = `${timeStr}:00`;
    } else {
      throw new Error(
        `Invalid ${fieldName} format: ${timeStr}. Expected HH:mm:ss or HH:mm`,
      );
    }

    // Pad hours with leading zero if needed
    const [hours, minutes, seconds] = formattedTime.split(':');
    const paddedHours = hours.padStart(2, '0');

    // Validate ranges
    const h = parseInt(paddedHours, 10);
    const m = parseInt(minutes, 10);
    const s = parseInt(seconds, 10);

    if (h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) {
      throw new Error(`Invalid ${fieldName} value: ${timeStr}`);
    }

    return `${paddedHours}:${minutes}:${seconds}`;
  }

  /**
   * Validate that clock out time is after clock in time
   */
  private validateTimeOrder(clockIn: string, clockOut: string): void {
    const [inH, inM, inS] = clockIn.split(':').map(Number);
    const [outH, outM, outS] = clockOut.split(':').map(Number);

    const inSeconds = inH * 3600 + inM * 60 + inS;
    const outSeconds = outH * 3600 + outM * 60 + outS;

    if (outSeconds <= inSeconds) {
      throw new Error(
        `Clock Out time (${clockOut}) must be after Clock In time (${clockIn})`,
      );
    }
  }

  /**
   * Generate a template Excel file for HR to fill
   */
  async generateTemplate(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Attendance');

    worksheet.columns = [
      { header: 'Employee ID', key: 'employeeId', width: 12 },
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Clock In', key: 'clockIn', width: 10 },
      { header: 'Clock Out', key: 'clockOut', width: 10 },
    ];

    worksheet.addRow({
      employeeId: 1,
      date: '2025-11-06',
      clockIn: '09:00:00',
      clockOut: '17:30:00',
    });

    const data = await workbook.xlsx.writeBuffer();
    return Buffer.from(data as ArrayBuffer);
  }
}
