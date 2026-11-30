import type { MemberRole } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { GitHubInstallation, GitHubRepository } from '../github/github-types.js';

export type InstallationRepository = GitHubRepository & { readonly installationId: string };

interface StoredRow {
  readonly id: string;
  readonly githubId: string;
}

/**
 * Statements shared by the API (sign-in) and the worker (reconciliation). They run inside the
 * transaction of the caller. Rows are written in the order of their GitHub id, so that two
 * concurrent synchronizations wait for each other instead of deadlocking.
 */
@Injectable()
export class AccessStore {
  /** Returns our id by GitHub id. The rows stay locked until the end of the transaction. */
  async upsertInstallations(
    manager: EntityManager,
    installations: readonly GitHubInstallation[],
  ): Promise<Map<string, string>> {
    const rows: StoredRow[] = await manager.query(
      `INSERT INTO installation (github_id, account_login, account_type, suspended_at)
       SELECT * FROM unnest($1::bigint[], $2::text[], $3::account_type[], $4::timestamptz[]) AS t(github_id)
       ORDER BY t.github_id
       ON CONFLICT (github_id) DO UPDATE SET
         account_login = EXCLUDED.account_login, account_type = EXCLUDED.account_type,
         suspended_at = EXCLUDED.suspended_at, deleted_at = NULL, updated_at = now()
       RETURNING id, github_id AS "githubId"`,
      [
        installations.map((item) => item.githubId),
        installations.map((item) => item.accountLogin),
        installations.map((item) => item.accountType),
        installations.map((item) => item.suspendedAt),
      ],
    );
    return new Map(rows.map((row) => [row.githubId, row.id]));
  }

  /**
   * Hides an uninstalled installation from everybody. The findings stay until the retention
   * period ends. Does nothing for an unknown or an already deleted installation.
   */
  async markDeleted(manager: EntityManager, githubId: string): Promise<void> {
    const [rows]: [StoredRow[], number] = await manager.query(
      `UPDATE installation
       SET deleted_at = now(), repositories_synced_at = NULL, updated_at = now()
       WHERE github_id = $1 AND deleted_at IS NULL
       RETURNING id, github_id AS "githubId"`,
      [githubId],
    );
    const installationId = rows[0]?.id;
    if (!installationId) {
      return;
    }
    await this.markRemoved(manager, installationId, []);
    await manager.query(
      `DELETE FROM repository_access
       WHERE repository_id IN (SELECT id FROM repository WHERE installation_id = $1)`,
      [installationId],
    );
    await manager.query(`DELETE FROM installation_member WHERE installation_id = $1`, [
      installationId,
    ]);
  }

  /** Forgets everything a user could access. Returns our id of the user, if known. */
  async forgetUserAccess(manager: EntityManager, userGithubId: string): Promise<string | null> {
    const [user]: { id: string }[] = await manager.query(
      // The same lock as at sign-in, so the two do not interleave.
      `SELECT id FROM app_user WHERE github_id = $1 FOR UPDATE`,
      [userGithubId],
    );
    if (!user) {
      return null;
    }
    await manager.query(`DELETE FROM repository_access WHERE user_id = $1`, [user.id]);
    await manager.query(`DELETE FROM installation_member WHERE user_id = $1`, [user.id]);
    return user.id;
  }

  /**
   * Creates or refreshes repositories; the key is the GitHub id, because a repository can be
   * renamed or transferred to another installation. Returns our id by GitHub id.
   */
  async upsertRepositories(
    manager: EntityManager,
    repositories: readonly InstallationRepository[],
  ): Promise<Map<string, string>> {
    const rows: StoredRow[] = await manager.query(
      `INSERT INTO repository (github_id, full_name, default_branch, is_private, installation_id)
       SELECT *
       FROM unnest($1::bigint[], $2::text[], $3::text[], $4::boolean[], $5::uuid[]) AS t(github_id)
       ORDER BY t.github_id
       ON CONFLICT (github_id) DO UPDATE SET
         installation_id = EXCLUDED.installation_id, full_name = EXCLUDED.full_name,
         default_branch = EXCLUDED.default_branch, is_private = EXCLUDED.is_private,
         removed_at = NULL, updated_at = now()
       RETURNING id, github_id AS "githubId"`,
      [
        repositories.map((item) => item.githubId),
        repositories.map((item) => item.fullName),
        repositories.map((item) => item.defaultBranch),
        repositories.map((item) => item.isPrivate),
        repositories.map((item) => item.installationId),
      ],
    );
    return new Map(rows.map((row) => [row.githubId, row.id]));
  }

  /** Marks the repositories of the installation that are not in the complete list. */
  async markRemoved(
    manager: EntityManager,
    installationId: string,
    presentGithubIds: readonly string[],
  ): Promise<void> {
    await manager.query(
      `UPDATE repository SET removed_at = now(), updated_at = now()
       WHERE installation_id = $1 AND removed_at IS NULL AND github_id <> ALL($2::bigint[])`,
      [installationId, presentGithubIds],
    );
  }

  /**
   * Removes a user from installations GitHub no longer reports and adds the others.
   * Existing roles in organizations are left to `recalculateRoles`.
   */
  async replaceMemberships(
    manager: EntityManager,
    userId: string,
    memberships: readonly { installationId: string; role: MemberRole | null }[],
  ): Promise<void> {
    const ids = memberships.map((item) => item.installationId);
    await manager.query(
      `DELETE FROM installation_member WHERE user_id = $1 AND installation_id <> ALL($2::uuid[])`,
      [userId, ids],
    );
    await manager.query(
      `INSERT INTO installation_member AS m (user_id, installation_id, role)
       SELECT $1::uuid, t.installation_id, COALESCE(t.role, 'member')
       FROM unnest($2::uuid[], $3::member_role[]) AS t(installation_id, role)
       ON CONFLICT (installation_id, user_id) DO UPDATE SET role = EXCLUDED.role, updated_at = now()
       WHERE m.role <> EXCLUDED.role AND EXISTS (
         SELECT 1 FROM unnest($2::uuid[], $3::member_role[]) AS t(installation_id, role)
         WHERE t.installation_id = m.installation_id AND t.role IS NOT NULL
       )`,
      [userId, ids, memberships.map((item) => item.role)],
    );
  }

  /** Forgets everything the user could access and stores what GitHub reports now. */
  async replaceAccess(
    manager: EntityManager,
    userId: string,
    access: ReadonlyMap<string, boolean>,
  ): Promise<void> {
    await manager.query(`DELETE FROM repository_access WHERE user_id = $1`, [userId]);
    await manager.query(
      `INSERT INTO repository_access (user_id, repository_id, is_admin)
       SELECT $1::uuid, t.* FROM unnest($2::uuid[], $3::boolean[]) AS t`,
      [userId, [...access.keys()], [...access.values()]],
    );
  }

  /**
   * Organization roles: owner(u, i) ⇔ R(i) ≠ ∅ ∧ ∀ r ∈ R(i): admin(u, r), where R(i) is the set
   * of active repositories. A role may be raised only when R(i) is known to be complete:
   * the admin of a part of the repositories must not become the owner of all.
   */
  async recalculateRoles(
    manager: EntityManager,
    installationIds: readonly string[],
    { mayRaise }: { mayRaise: boolean },
  ): Promise<void> {
    await manager.query(
      `WITH qualified AS (
         SELECT m.id,
           EXISTS (
             SELECT 1 FROM repository r
             WHERE r.installation_id = m.installation_id AND r.removed_at IS NULL
           ) AND NOT EXISTS (
             SELECT 1 FROM repository r
             LEFT JOIN repository_access a
               ON a.repository_id = r.id AND a.user_id = m.user_id AND a.is_admin
             WHERE r.installation_id = m.installation_id AND r.removed_at IS NULL AND a.user_id IS NULL
           ) AS is_owner
         FROM installation_member m
         JOIN installation i ON i.id = m.installation_id
         WHERE m.installation_id = ANY($1::uuid[]) AND i.account_type = 'organization'
       )
       UPDATE installation_member m
       SET role = CASE WHEN q.is_owner THEN 'owner' ELSE 'member' END::member_role, updated_at = now()
       FROM qualified q
       WHERE m.id = q.id AND (m.role = 'owner') <> q.is_owner AND (NOT q.is_owner OR $2)`,
      [installationIds, mayRaise],
    );
  }
}
