import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ScanRules1796227200000 implements MigrationInterface {
  name = 'ScanRules1796227200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "scan" ADD "rules_hash" character varying(64)`);
    await queryRunner.query(
      `ALTER TABLE "scan" ADD "files_truncated" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "scan" ADD CONSTRAINT "ck_scan_rules_hash" CHECK ("rules_hash" ~ '^[0-9a-f]{64}$')`,
    );
    await queryRunner.query(
      `ALTER TABLE "scan" ADD CONSTRAINT "ck_scan_truncated" CHECK ("files_truncated" >= 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "scan" DROP CONSTRAINT "ck_scan_truncated"`);
    await queryRunner.query(`ALTER TABLE "scan" DROP CONSTRAINT "ck_scan_rules_hash"`);
    await queryRunner.query(`ALTER TABLE "scan" DROP COLUMN "files_truncated"`);
    await queryRunner.query(`ALTER TABLE "scan" DROP COLUMN "rules_hash"`);
  }
}
