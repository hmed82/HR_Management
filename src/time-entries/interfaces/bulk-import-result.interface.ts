export interface BulkImportError {
  employeeId: number | null;
  date: string | null;
  error: string;
}

export interface BulkImportResult {
  total: number;
  imported: number;
  failed: number;
  errors: BulkImportError[];
}
