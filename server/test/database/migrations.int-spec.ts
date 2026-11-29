import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENTITIES } from '../../src/database/entities.js';
import { createEmptyTestDataSource, requireTestDatabaseUrl } from './helpers.js';

async function listObjects(dataSource: DataSource): Promise<{ tables: string[]; enums: string[] }> {
  const tables: { name: string }[] = await dataSource.query(
    `SELECT tablename AS name FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> 'migrations' ORDER BY 1`,
  );
  const enums: { name: string }[] = await dataSource.query(
    `SELECT t.typname AS name FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typtype = 'e' ORDER BY 1`,
  );
  return { tables: tables.map((row) => row.name), enums: enums.map((row) => row.name) };
}

describe('requireTestDatabaseUrl', () => {
  it('refuses a database that is not marked as a test one', () => {
    expect(() => requireTestDatabaseUrl('postgresql://u:p@localhost/leakguard')).toThrow(/_test/);
    expect(() => requireTestDatabaseUrl(undefined)).toThrow(/not set/);
  });
});

describe('migrations', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = await createEmptyTestDataSource();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('apply, revert completely and apply again', async () => {
    await dataSource.runMigrations();
    const applied = await listObjects(dataSource);
    expect(applied.tables).toHaveLength(ENTITIES.length);

    for (let i = 0; i < dataSource.migrations.length; i++) {
      await dataSource.undoLastMigration();
    }
    expect(await listObjects(dataSource)).toEqual({ tables: [], enums: [] });

    await dataSource.runMigrations();
    expect(await listObjects(dataSource)).toEqual(applied);
  });

  it('match the entities, so no migration is missing', async () => {
    const pending = await dataSource.driver.createSchemaBuilder().log();

    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('cover every foreign key with an index', async () => {
    // PostgreSQL does not index foreign keys itself; without an index each cascade scans the table.
    // A partial index helps only if its predicate is `<fk column> IS NOT NULL`.
    const uncovered: unknown[] = await dataSource.query(
      `SELECT c.conname FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace AND NOT EXISTS (
         SELECT 1 FROM pg_index i
         WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
           AND (i.indpred IS NULL
             OR pg_get_expr(i.indpred, i.indrelid) = format('(%I IS NOT NULL)', a.attname))
       )`,
    );

    expect(uncovered).toEqual([]);
  });
});
