import type { MigrationInterface, QueryRunner } from 'typeorm';

export class UnfinishedScans1796054400000 implements MigrationInterface {
  name = 'UnfinishedScans1796054400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "idx_scan_unfinished" ON "scan" ("created_at") WHERE "status" IN ('queued', 'running')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."idx_scan_unfinished"`);
  }
}
