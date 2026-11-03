import {
  ArgumentsHost,
  Catch,
  HttpException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { mapDbError } from '@/common/utils/db-errors.util';

/**
 * Global catch-all exception filter, registered via APP_FILTER.
 *
 * Responsibilities:
 * 1. HttpExceptions (validation errors, guards, service-level
 *    ConflictException/NotFoundException/...) → delegated to Nest's built-in
 *    handling via `super.catch`, so their behavior is untouched.
 * 2. Recognized database errors → translated to consistent HTTP responses by
 *    `mapDbError` (unique → 409, FK → 400/409, not null/check/format → 400,
 *    deadlocks/connection issues → 503). This is the safety net for `save()`
 *    calls without service-level try/catch.
 * 3. Anything else → 500 with a generic message; details are logged but never
 *    leaked to clients.
 */
@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    // Already a proper HTTP exception → preserve Nest's default behavior
    if (exception instanceof HttpException) {
      super.catch(exception, host);
      return;
    }

    // Known database error → mapped status + message
    const mapped = mapDbError(exception);
    if (mapped) {
      super.catch(mapped, host);
      return;
    }

    // Unknown error → log with stack, respond with a generic 500
    this.logger.error(
      exception instanceof Error ? exception.message : String(exception),
      exception instanceof Error ? exception.stack : undefined,
    );
    super.catch(new InternalServerErrorException(), host);
  }
}
