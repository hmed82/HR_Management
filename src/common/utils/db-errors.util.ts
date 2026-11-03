import {
  BadRequestException,
  ConflictException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * Maps TypeORM/DB driver errors to proper HTTP exceptions.
 *
 * Two layers:
 * - `uniqueViolationToConflict` — services wrap `save()` in try/catch and use
 *   this to return precise, context-specific messages (or rethrow).
 * - `mapDbError` — generic fallback used by the global AllExceptionsFilter to
 *   translate common driver error codes into consistent HTTP responses.
 */

/** Subset of properties exposed by driver errors, top-level or wrapped. */
interface DriverErrorShape {
  code?: string | number; // postgres/sqlite SQLSTATE, mysql 'ER_*', node 'E*'
  errno?: number; // mysql/mariadb numeric code
  number?: number; // mssql numeric code
  detail?: string; // postgres DETAIL field
  message?: string;
}

type WrappedError = DriverErrorShape & {
  driverError?: DriverErrorShape; // TypeORM QueryFailedError wrapper
  original?: DriverErrorShape; // other wrappers
};

/** Collects driver properties whether the error is raw or wrapped by TypeORM. */
function unwrap(error: unknown): DriverErrorShape {
  const err = (error ?? {}) as WrappedError;
  return {
    code: err.code ?? err.driverError?.code ?? err.original?.code,
    errno: err.errno ?? err.driverError?.errno ?? err.original?.errno,
    number: err.number ?? err.driverError?.number ?? err.original?.number,
    detail: err.detail ?? err.driverError?.detail ?? err.original?.detail,
    message: err.message ?? err.driverError?.message ?? err.original?.message,
  };
}

function isUniqueViolation(e: DriverErrorShape): boolean {
  const code = e.code;
  if (
    code === '23505' || // postgres
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    (typeof code === 'string' && code.startsWith('ER_DUP_')) || // mysql: ER_DUP_ENTRY etc
    e.number === 2627 ||
    e.number === 2601
  ) {
    return true;
  }

  if (code === 'SQLITE_CONSTRAINT') {
    // Generic sqlite constraint code: the message names the actual kind.
    // Only treat it as unique when it isn't clearly another constraint type
    // (fk / notnull / check) — fall back to unique when unparseable, since
    // that was the common case this util was written for.
    const kind = sqliteConstraintKind(e.message);
    return kind === 'unique' || kind === null;
  }

  return false;
}

/**
 * Maps a TypeORM/DB driver unique-constraint violation to a 409 ConflictException.
 * Returns null if the error is not a unique violation, so callers can rethrow.
 */
export function uniqueViolationToConflict(
  error: unknown,
  message: string,
): ConflictException | null {
  return isUniqueViolation(unwrap(error))
    ? new ConflictException(message)
    : null;
}

/** Classifies a generic (driver-dependent) SQLite constraint message. */
function sqliteConstraintKind(
  message?: string,
): 'unique' | 'fk' | 'notnull' | 'check' | null {
  if (!message) return null;
  const m = message.toLowerCase();
  if (
    m.includes('unique constraint failed') ||
    m.includes('primary key constraint failed')
  ) {
    return 'unique';
  }
  if (m.includes('foreign key constraint failed')) return 'fk';
  if (m.includes('not null constraint failed')) return 'notnull';
  if (m.includes('check constraint failed')) return 'check';
  return null;
}

/**
 * Foreign-key violations have two distinct meanings:
 * - the referenced record does not exist (INSERT/UPDATE with bad id) → 400
 * - the record cannot be removed/changed because others reference it → 409
 * Not every driver reports which case happened, so fall back to a combined
 * message with 400.
 */
function fkViolationToHttp(e: DriverErrorShape): HttpException {
  const referencedByOthers = new ConflictException(
    'Record is referenced by other records and cannot be deleted or updated',
  );
  const notPresent = new BadRequestException('Related record does not exist');

  const detail = (e.detail ?? '').toLowerCase();
  if (detail.includes('is not present in table')) return notPresent;
  if (detail.includes('is still referenced from table'))
    return referencedByOthers;

  if (e.errno === 1452) return notPresent; // mysql: child row with missing parent
  if (e.errno === 1451) return referencedByOthers; // mysql: parent still referenced

  if (e.number === 547) {
    // mssql: disambiguate by statement kind in the message
    return (e.message ?? '').toLowerCase().includes('delete statement')
      ? referencedByOthers
      : notPresent;
  }

  // Ambiguous (e.g. sqlite) → 400 with a message covering both cases
  return new BadRequestException(
    'Invalid reference: related record does not exist, or the record is referenced by other records',
  );
}

/**
 * Translates a common, recognizable database error into a consistent HTTP
 * exception. Returns null for anything unrecognized (the caller decides
 * what to do, typically 500).
 */
export function mapDbError(error: unknown): HttpException | null {
  const e = unwrap(error);

  const codeStr = typeof e.code === 'string' ? e.code : undefined;
  const num =
    e.number ?? e.errno ?? (typeof e.code === 'number' ? e.code : undefined);
  const sqliteKind = sqliteConstraintKind(e.message);
  const isGenericSqlite = codeStr === 'SQLITE_CONSTRAINT';

  // Unique constraint → 409
  if (isUniqueViolation(e)) {
    return new ConflictException('Resource already exists');
  }

  // Foreign key violation → 400 or 409
  if (
    codeStr === '23503' ||
    codeStr === '23001' || // postgres
    num === 1451 ||
    num === 1452 || // mysql
    num === 547 || // mssql
    codeStr === 'SQLITE_CONSTRAINT_FOREIGNKEY' ||
    (isGenericSqlite && sqliteKind === 'fk')
  ) {
    return fkViolationToHttp(e);
  }

  // NOT NULL violation → 400
  if (
    codeStr === '23502' || // postgres
    num === 1048 || // mysql
    num === 515 || // mssql
    codeStr === 'SQLITE_CONSTRAINT_NOTNULL' ||
    (isGenericSqlite && sqliteKind === 'notnull')
  ) {
    return new BadRequestException('A required field is missing');
  }

  // CHECK constraint violation → 400
  if (
    codeStr === '23514' || // postgres
    num === 3819 || // mysql 8+
    codeStr === 'SQLITE_CONSTRAINT_CHECK' ||
    (isGenericSqlite && sqliteKind === 'check')
  ) {
    return new BadRequestException('Value violates a database constraint');
  }

  // Invalid literal format (e.g. 'abc' for an int column) → 400
  if (codeStr === '22P02' || num === 245) {
    return new BadRequestException('Invalid value format for a field');
  }

  // Value too long → 400
  if (codeStr === '22001' || num === 1406) {
    return new BadRequestException('Value is too long for a field');
  }

  // Numeric value out of range → 400
  if (codeStr === '22003' || num === 1264) {
    return new BadRequestException('Value is out of range for a field');
  }

  // Transient conflicts (deadlock / serialization failure / lock timeout) → 503
  if (
    codeStr === '40001' ||
    codeStr === '40P01' || // postgres
    num === 1213 ||
    num === 1205 || // mysql
    codeStr === 'SQLITE_BUSY' ||
    codeStr === 'SQLITE_LOCKED'
  ) {
    return new ServiceUnavailableException(
      'Database is busy, please retry the request',
    );
  }

  // Database unreachable → 503
  if (
    codeStr === 'ECONNREFUSED' ||
    codeStr === 'ETIMEDOUT' ||
    codeStr === 'ECONNRESET' ||
    codeStr === 'EHOSTUNREACH'
  ) {
    return new ServiceUnavailableException('Database is currently unavailable');
  }

  return null;
}
