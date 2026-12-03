/**
 * Minimal async mutex: serializes async critical sections within one process.
 *
 * Used to serialize time-entry writes on SQLite, where TypeORM shares a single
 * connection: a failed concurrent save() (e.g. unique-constraint violation)
 * rolls back whatever transaction is open on that shared connection, which can
 * silently drop another request's committed work. Serializing writes removes
 * the crossfire; on server databases (MySQL/MariaDB/Postgres) the mutex is
 * simply redundant but harmless for a single-node deployment.
 */
export class AsyncMutex {
  private tail: Promise<unknown> = Promise.resolve();

  runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn, fn);
    // Keep the chain alive regardless of fn's outcome.
    this.tail = result.catch(() => undefined);
    return result;
  }
}
