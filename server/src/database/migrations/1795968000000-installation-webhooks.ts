import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InstallationWebhooks1795968000000 implements MigrationInterface {
  name = 'InstallationWebhooks1795968000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "installation" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "webhook_delivery" ADD "user_github_id" bigint`);
    await queryRunner.query(
      `CREATE INDEX "idx_webhook_delivery_received" ON "webhook_delivery" ("created_at") WHERE "status" = 'received'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."idx_webhook_delivery_received"`);
    await queryRunner.query(`ALTER TABLE "webhook_delivery" DROP COLUMN "user_github_id"`);
    await queryRunner.query(`ALTER TABLE "installation" DROP COLUMN "deleted_at"`);
  }
}
