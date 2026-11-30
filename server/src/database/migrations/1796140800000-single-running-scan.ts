import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SingleRunningScan1796140800000 implements MigrationInterface {
  name = 'SingleRunningScan1796140800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_scan_running" ON "scan" ("repository_id") WHERE "status" = 'running'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_scan_running"`);
  }
}
