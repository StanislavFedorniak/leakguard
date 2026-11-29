import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RepositoryAccess1795960800000 implements MigrationInterface {
  name = 'RepositoryAccess1795960800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "installation" ADD "repositories_synced_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `CREATE TABLE "repository_access" ("user_id" uuid NOT NULL, "repository_id" uuid NOT NULL, "is_admin" boolean NOT NULL, CONSTRAINT "pk_repository_access" PRIMARY KEY ("user_id", "repository_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_repository_access_repository_id" ON "repository_access" ("repository_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "repository_access" ADD CONSTRAINT "fk_repository_access_user_id" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "repository_access" ADD CONSTRAINT "fk_repository_access_repository_id" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "repository_access"`);
    await queryRunner.query(`ALTER TABLE "installation" DROP COLUMN "repositories_synced_at"`);
  }
}
