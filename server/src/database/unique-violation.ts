import { QueryFailedError } from 'typeorm';

const UNIQUE_VIOLATION = '23505';

/** Whether the error is a duplicate, of the given constraint or of any. */
export function isUniqueViolation(error: unknown, constraintName?: string): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const { code, constraint }: { code?: unknown; constraint?: unknown } = error.driverError;
  return (
    code === UNIQUE_VIOLATION && (constraintName === undefined || constraint === constraintName)
  );
}
