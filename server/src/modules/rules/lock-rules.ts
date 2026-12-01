import type { EntityManager } from 'typeorm';

/** One change of the rules of an installation at a time; otherwise two could exceed a limit. */
export async function lockRules(manager: EntityManager, installationId: string): Promise<void> {
  await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 1))`, [installationId]);
}
