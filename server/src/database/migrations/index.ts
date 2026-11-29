import type { MigrationInterface } from 'typeorm';
import { InitialSchema1795955051225 } from './1795955051225-initial-schema.js';

/** All migrations in chronological order. Add every generated migration here. */
export const MIGRATIONS: (new () => MigrationInterface)[] = [InitialSchema1795955051225];
