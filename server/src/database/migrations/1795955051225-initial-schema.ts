import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Generated, then edited: the generator created the enums shared by several tables
 * (severity, finding_status) once per table.
 */
export class InitialSchema1795955051225 implements MigrationInterface {
  name = 'InitialSchema1795955051225';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."account_type" AS ENUM('user', 'organization')`);
    await queryRunner.query(
      `CREATE TABLE "installation" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "github_id" bigint NOT NULL, "account_login" character varying(100) NOT NULL, "account_type" "public"."account_type" NOT NULL, "suspended_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "uq_installation_github_id" UNIQUE ("github_id"), CONSTRAINT "pk_installation" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "repository" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "github_id" bigint NOT NULL, "installation_id" uuid NOT NULL, "full_name" character varying(255) NOT NULL, "default_branch" character varying(255) NOT NULL, "is_private" boolean NOT NULL, "removed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "uq_repository_github_id" UNIQUE ("github_id"), CONSTRAINT "pk_repository" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_repository_installation_id" ON "repository"  ("installation_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "app_user" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "github_id" bigint NOT NULL, "login" character varying(100) NOT NULL, "avatar_url" character varying(512), CONSTRAINT "uq_app_user_github_id" UNIQUE ("github_id"), CONSTRAINT "pk_app_user" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."scan_type" AS ENUM('initial', 'incremental', 'manual')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."scan_status" AS ENUM('queued', 'running', 'completed', 'failed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "scan" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "repository_id" uuid NOT NULL, "type" "public"."scan_type" NOT NULL, "status" "public"."scan_status" NOT NULL DEFAULT 'queued', "head_sha" character varying(64), "requested_by_id" uuid, "files_total" integer NOT NULL DEFAULT '0', "files_scanned" integer NOT NULL DEFAULT '0', "files_skipped" integer NOT NULL DEFAULT '0', "commits_scanned" integer NOT NULL DEFAULT '0', "new_findings" integer NOT NULL DEFAULT '0', "started_at" TIMESTAMP WITH TIME ZONE, "finished_at" TIMESTAMP WITH TIME ZONE, "error_code" character varying(64), CONSTRAINT "ck_scan_counters" CHECK (LEAST("files_total", "files_scanned", "files_skipped", "commits_scanned", "new_findings") >= 0), CONSTRAINT "ck_scan_error" CHECK ("error_code" IS NULL OR "status" = 'failed'), CONSTRAINT "ck_scan_duration" CHECK ("finished_at" >= "started_at"), CONSTRAINT "ck_scan_started" CHECK ("status" NOT IN ('running', 'completed') OR "started_at" IS NOT NULL), CONSTRAINT "ck_scan_finished" CHECK (("status" IN ('completed', 'failed')) = ("finished_at" IS NOT NULL)), CONSTRAINT "pk_scan" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_scan_requested_by_id" ON "scan"  ("requested_by_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_scan_active_full" ON "scan"  ("repository_id") WHERE "type" <> 'incremental' AND "status" IN ('queued', 'running')`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_scan_repository_id_created_at" ON "scan"  ("repository_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."finding_kind" AS ENUM('secret', 'committed_file', 'gitignore')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."severity" AS ENUM('low', 'medium', 'high', 'critical')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."finding_status" AS ENUM('open', 'resolved', 'false_positive', 'ignored')`,
    );
    await queryRunner.query(
      `CREATE TABLE "finding" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "repository_id" uuid NOT NULL, "kind" "public"."finding_kind" NOT NULL, "fingerprint" character varying(64) NOT NULL, "rule_id" character varying(64) NOT NULL, "category" character varying(32), "severity" "public"."severity" NOT NULL, "status" "public"."finding_status" NOT NULL DEFAULT 'open', "score" double precision, "masked_preview" character varying(64), "suggestions" text array NOT NULL DEFAULT '{}', "first_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL, "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "uq_finding_repository_id_fingerprint" UNIQUE ("repository_id", "fingerprint"), CONSTRAINT "ck_finding_seen" CHECK ("last_seen_at" >= "first_seen_at"), CONSTRAINT "ck_finding_score" CHECK ("score" BETWEEN 0 AND 1), CONSTRAINT "ck_finding_suggestions" CHECK ("kind" = 'gitignore' OR cardinality("suggestions") = 0), CONSTRAINT "ck_finding_secret_fields" CHECK (("kind" = 'secret') = ("masked_preview" IS NOT NULL) AND ("kind" = 'secret') = ("score" IS NOT NULL) AND ("kind" = 'secret') = ("category" IS NOT NULL)), CONSTRAINT "ck_finding_fingerprint" CHECK ("fingerprint" ~ '^[0-9a-f]{64}$'), CONSTRAINT "pk_finding" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_finding_repository_id_status_severity" ON "finding"  ("repository_id", "status", "severity") `,
    );
    await queryRunner.query(`CREATE TYPE "public"."occurrence_source" AS ENUM('head', 'history')`);
    await queryRunner.query(
      `CREATE TABLE "finding_occurrence" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "finding_id" uuid NOT NULL, "scan_id" uuid, "source" "public"."occurrence_source" NOT NULL, "commit_sha" character varying(64) NOT NULL, "path" character varying(1024) NOT NULL, "start_line" integer NOT NULL, "start_column" integer NOT NULL, "end_line" integer NOT NULL, "end_column" integer NOT NULL, "rule_id" character varying(64) NOT NULL, "score" double precision, "severity" "public"."severity" NOT NULL, CONSTRAINT "ck_finding_occurrence_score" CHECK ("score" BETWEEN 0 AND 1), CONSTRAINT "ck_finding_occurrence_range" CHECK (("end_line", "end_column") >= ("start_line", "start_column")), CONSTRAINT "ck_finding_occurrence_start" CHECK ("start_line" >= 1 AND "start_column" >= 1), CONSTRAINT "pk_finding_occurrence" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_finding_occurrence_finding_id" ON "finding_occurrence"  ("finding_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_finding_occurrence_scan_id" ON "finding_occurrence"  ("scan_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_finding_occurrence_history" ON "finding_occurrence"  ("finding_id", "commit_sha", "path", "start_line", "start_column") WHERE "source" = 'history'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_finding_occurrence_head" ON "finding_occurrence"  ("finding_id", "path", "start_line", "start_column") WHERE "source" = 'head'`,
    );
    await queryRunner.query(
      `CREATE TABLE "finding_status_change" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "finding_id" uuid NOT NULL, "from_status" "public"."finding_status" NOT NULL, "to_status" "public"."finding_status" NOT NULL, "changed_by_id" uuid, "comment" character varying(1000), CONSTRAINT "ck_finding_status_change_transition" CHECK (("from_status" = 'open') <> ("to_status" = 'open')), CONSTRAINT "pk_finding_status_change" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_finding_status_change_changed_by_id" ON "finding_status_change"  ("changed_by_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_finding_status_change_finding_id_created_at" ON "finding_status_change"  ("finding_id", "created_at") `,
    );
    await queryRunner.query(`CREATE TYPE "public"."member_role" AS ENUM('owner', 'member')`);
    await queryRunner.query(
      `CREATE TABLE "installation_member" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "installation_id" uuid NOT NULL, "user_id" uuid NOT NULL, "role" "public"."member_role" NOT NULL, CONSTRAINT "uq_installation_member_installation_id_user_id" UNIQUE ("installation_id", "user_id"), CONSTRAINT "pk_installation_member" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_installation_member_user_id" ON "installation_member"  ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."notification_type" AS ENUM('new_finding', 'finding_reopened', 'scan_completed', 'scan_failed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "notification" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "user_id" uuid NOT NULL, "type" "public"."notification_type" NOT NULL, "finding_id" uuid, "scan_id" uuid, "read_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "ck_notification_target" CHECK (CASE WHEN "type" IN ('new_finding', 'finding_reopened') THEN "finding_id" IS NOT NULL ELSE "scan_id" IS NOT NULL END), CONSTRAINT "pk_notification" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_notification_finding_id" ON "notification"  ("finding_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_notification_scan_id" ON "notification"  ("scan_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_notification_unread" ON "notification"  ("user_id") WHERE "read_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_notification_user_id_created_at" ON "notification"  ("user_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."credential_class" AS ENUM('broad', 'limited', 'test-mode')`,
    );
    await queryRunner.query(
      `CREATE TABLE "custom_rule" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "installation_id" uuid NOT NULL, "name" character varying(100) NOT NULL, "pattern" character varying(512) NOT NULL, "case_insensitive" boolean NOT NULL DEFAULT false, "confidence" double precision NOT NULL DEFAULT '0.6', "keywords" text array NOT NULL DEFAULT '{}', "credential_class" "public"."credential_class" NOT NULL DEFAULT 'limited', "enabled" boolean NOT NULL DEFAULT true, CONSTRAINT "uq_custom_rule_installation_id_name" UNIQUE ("installation_id", "name"), CONSTRAINT "ck_custom_rule_pattern" CHECK ("pattern" ~ '[^[:space:]]'), CONSTRAINT "ck_custom_rule_confidence" CHECK ("confidence" BETWEEN 0 AND 1), CONSTRAINT "pk_custom_rule" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "ignore_path" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "installation_id" uuid NOT NULL, "repository_id" uuid, "pattern" character varying(256) NOT NULL, CONSTRAINT "pk_ignore_path" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_ignore_path_installation_id" ON "ignore_path"  ("installation_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_ignore_path_repository" ON "ignore_path"  ("repository_id", "pattern") WHERE "repository_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_ignore_path_installation" ON "ignore_path"  ("installation_id", "pattern") WHERE "repository_id" IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "rule_override" ("installation_id" uuid NOT NULL, "rule_id" character varying(64) NOT NULL, "enabled" boolean NOT NULL, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "pk_rule_override" PRIMARY KEY ("installation_id", "rule_id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "scanned_commit" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "repository_id" uuid NOT NULL, "scan_id" uuid NOT NULL, "sha" character varying(64) NOT NULL, "committed_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "uq_scanned_commit_repository_id_sha" UNIQUE ("repository_id", "sha"), CONSTRAINT "pk_scanned_commit" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_scanned_commit_scan_id" ON "scanned_commit"  ("scan_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."webhook_status" AS ENUM('received', 'processed', 'skipped', 'failed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "webhook_delivery" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "delivery_id" uuid NOT NULL, "event" character varying(64) NOT NULL, "action" character varying(64), "installation_github_id" bigint, "repository_github_id" bigint, "status" "public"."webhook_status" NOT NULL DEFAULT 'received', CONSTRAINT "uq_webhook_delivery_delivery_id" UNIQUE ("delivery_id"), CONSTRAINT "pk_webhook_delivery" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_webhook_delivery_created_at" ON "webhook_delivery"  ("created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "repository" ADD CONSTRAINT "fk_repository_installation_id" FOREIGN KEY ("installation_id") REFERENCES "installation"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "scan" ADD CONSTRAINT "fk_scan_repository_id" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "scan" ADD CONSTRAINT "fk_scan_requested_by_id" FOREIGN KEY ("requested_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding" ADD CONSTRAINT "fk_finding_repository_id" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_occurrence" ADD CONSTRAINT "fk_finding_occurrence_finding_id" FOREIGN KEY ("finding_id") REFERENCES "finding"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_occurrence" ADD CONSTRAINT "fk_finding_occurrence_scan_id" FOREIGN KEY ("scan_id") REFERENCES "scan"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_status_change" ADD CONSTRAINT "fk_finding_status_change_finding_id" FOREIGN KEY ("finding_id") REFERENCES "finding"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_status_change" ADD CONSTRAINT "fk_finding_status_change_changed_by_id" FOREIGN KEY ("changed_by_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "installation_member" ADD CONSTRAINT "fk_installation_member_installation_id" FOREIGN KEY ("installation_id") REFERENCES "installation"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "installation_member" ADD CONSTRAINT "fk_installation_member_user_id" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ADD CONSTRAINT "fk_notification_user_id" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ADD CONSTRAINT "fk_notification_finding_id" FOREIGN KEY ("finding_id") REFERENCES "finding"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ADD CONSTRAINT "fk_notification_scan_id" FOREIGN KEY ("scan_id") REFERENCES "scan"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "custom_rule" ADD CONSTRAINT "fk_custom_rule_installation_id" FOREIGN KEY ("installation_id") REFERENCES "installation"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ignore_path" ADD CONSTRAINT "fk_ignore_path_installation_id" FOREIGN KEY ("installation_id") REFERENCES "installation"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ignore_path" ADD CONSTRAINT "fk_ignore_path_repository_id" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rule_override" ADD CONSTRAINT "fk_rule_override_installation_id" FOREIGN KEY ("installation_id") REFERENCES "installation"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "scanned_commit" ADD CONSTRAINT "fk_scanned_commit_repository_id" FOREIGN KEY ("repository_id") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "scanned_commit" ADD CONSTRAINT "fk_scanned_commit_scan_id" FOREIGN KEY ("scan_id") REFERENCES "scan"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "scanned_commit" DROP CONSTRAINT "fk_scanned_commit_scan_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "scanned_commit" DROP CONSTRAINT "fk_scanned_commit_repository_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rule_override" DROP CONSTRAINT "fk_rule_override_installation_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ignore_path" DROP CONSTRAINT "fk_ignore_path_repository_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ignore_path" DROP CONSTRAINT "fk_ignore_path_installation_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "custom_rule" DROP CONSTRAINT "fk_custom_rule_installation_id"`,
    );
    await queryRunner.query(`ALTER TABLE "notification" DROP CONSTRAINT "fk_notification_scan_id"`);
    await queryRunner.query(
      `ALTER TABLE "notification" DROP CONSTRAINT "fk_notification_finding_id"`,
    );
    await queryRunner.query(`ALTER TABLE "notification" DROP CONSTRAINT "fk_notification_user_id"`);
    await queryRunner.query(
      `ALTER TABLE "installation_member" DROP CONSTRAINT "fk_installation_member_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "installation_member" DROP CONSTRAINT "fk_installation_member_installation_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_status_change" DROP CONSTRAINT "fk_finding_status_change_changed_by_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_status_change" DROP CONSTRAINT "fk_finding_status_change_finding_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_occurrence" DROP CONSTRAINT "fk_finding_occurrence_scan_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "finding_occurrence" DROP CONSTRAINT "fk_finding_occurrence_finding_id"`,
    );
    await queryRunner.query(`ALTER TABLE "finding" DROP CONSTRAINT "fk_finding_repository_id"`);
    await queryRunner.query(`ALTER TABLE "scan" DROP CONSTRAINT "fk_scan_requested_by_id"`);
    await queryRunner.query(`ALTER TABLE "scan" DROP CONSTRAINT "fk_scan_repository_id"`);
    await queryRunner.query(
      `ALTER TABLE "repository" DROP CONSTRAINT "fk_repository_installation_id"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_webhook_delivery_created_at"`);
    await queryRunner.query(`DROP TABLE "webhook_delivery"`);
    await queryRunner.query(`DROP TYPE "public"."webhook_status"`);
    await queryRunner.query(`DROP INDEX "public"."idx_scanned_commit_scan_id"`);
    await queryRunner.query(`DROP TABLE "scanned_commit"`);
    await queryRunner.query(`DROP TABLE "rule_override"`);
    await queryRunner.query(`DROP INDEX "public"."uq_ignore_path_installation"`);
    await queryRunner.query(`DROP INDEX "public"."uq_ignore_path_repository"`);
    await queryRunner.query(`DROP INDEX "public"."idx_ignore_path_installation_id"`);
    await queryRunner.query(`DROP TABLE "ignore_path"`);
    await queryRunner.query(`DROP TABLE "custom_rule"`);
    await queryRunner.query(`DROP TYPE "public"."credential_class"`);
    await queryRunner.query(`DROP INDEX "public"."idx_notification_user_id_created_at"`);
    await queryRunner.query(`DROP INDEX "public"."idx_notification_unread"`);
    await queryRunner.query(`DROP INDEX "public"."idx_notification_scan_id"`);
    await queryRunner.query(`DROP INDEX "public"."idx_notification_finding_id"`);
    await queryRunner.query(`DROP TABLE "notification"`);
    await queryRunner.query(`DROP TYPE "public"."notification_type"`);
    await queryRunner.query(`DROP INDEX "public"."idx_installation_member_user_id"`);
    await queryRunner.query(`DROP TABLE "installation_member"`);
    await queryRunner.query(`DROP TYPE "public"."member_role"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_finding_status_change_finding_id_created_at"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_finding_status_change_changed_by_id"`);
    await queryRunner.query(`DROP TABLE "finding_status_change"`);
    await queryRunner.query(`DROP INDEX "public"."uq_finding_occurrence_head"`);
    await queryRunner.query(`DROP INDEX "public"."uq_finding_occurrence_history"`);
    await queryRunner.query(`DROP INDEX "public"."idx_finding_occurrence_scan_id"`);
    await queryRunner.query(`DROP INDEX "public"."idx_finding_occurrence_finding_id"`);
    await queryRunner.query(`DROP TABLE "finding_occurrence"`);
    await queryRunner.query(`DROP TYPE "public"."occurrence_source"`);
    await queryRunner.query(`DROP INDEX "public"."idx_finding_repository_id_status_severity"`);
    await queryRunner.query(`DROP TABLE "finding"`);
    await queryRunner.query(`DROP TYPE "public"."finding_status"`);
    await queryRunner.query(`DROP TYPE "public"."severity"`);
    await queryRunner.query(`DROP TYPE "public"."finding_kind"`);
    await queryRunner.query(`DROP INDEX "public"."idx_scan_repository_id_created_at"`);
    await queryRunner.query(`DROP INDEX "public"."uq_scan_active_full"`);
    await queryRunner.query(`DROP INDEX "public"."idx_scan_requested_by_id"`);
    await queryRunner.query(`DROP TABLE "scan"`);
    await queryRunner.query(`DROP TYPE "public"."scan_status"`);
    await queryRunner.query(`DROP TYPE "public"."scan_type"`);
    await queryRunner.query(`DROP TABLE "app_user"`);
    await queryRunner.query(`DROP INDEX "public"."idx_repository_installation_id"`);
    await queryRunner.query(`DROP TABLE "repository"`);
    await queryRunner.query(`DROP TABLE "installation"`);
    await queryRunner.query(`DROP TYPE "public"."account_type"`);
  }
}
