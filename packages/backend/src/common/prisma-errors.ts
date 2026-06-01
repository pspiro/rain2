import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Maps Prisma's known request errors to HTTP exceptions so callers return a
 * meaningful status instead of a bare 500:
 *   P2002 unique constraint  → 409 Conflict   (e.g. duplicate email)
 *   P2025 record not found    → 404 Not Found  (e.g. update of a missing row)
 *   P2003 FK constraint       → 409 Conflict   (e.g. referencing a missing parent)
 *
 * `conflictMessage` lets callers give a domain-specific 409 message
 * (e.g. "Email already in use"). Unknown errors are rethrown untouched.
 */
export function translatePrismaError(err: unknown, conflictMessage?: string): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002':
        throw new ConflictException(conflictMessage ?? 'A record with these unique values already exists');
      case 'P2025':
        throw new NotFoundException('Record not found');
      case 'P2003':
        throw new ConflictException(conflictMessage ?? 'Referenced record does not exist');
    }
  }
  throw err;
}

/** True when the error is a Prisma unique-constraint (P2002) violation. */
export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}
