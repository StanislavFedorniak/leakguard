import { randomUUID } from 'node:crypto';
import { FINDING_STATUSES, canTransition } from '@leakguard/shared';
import type { DataSource, QueryRunner } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FindingOccurrence } from '../../src/modules/findings/finding-occurrence.entity.js';
import { FindingStatusChange } from '../../src/modules/findings/finding-status-change.entity.js';
import { Finding } from '../../src/modules/findings/finding.entity.js';
import { InstallationMember } from '../../src/modules/installations/installation-member.entity.js';
import { Installation } from '../../src/modules/installations/installation.entity.js';
import { Notification } from '../../src/modules/notifications/notification.entity.js';
import type { RepositoryEntity } from '../../src/modules/repositories/repository.entity.js';
import { CustomRule } from '../../src/modules/rules/custom-rule.entity.js';
import { IgnorePath } from '../../src/modules/rules/ignore-path.entity.js';
import { RuleOverride } from '../../src/modules/rules/rule-override.entity.js';
import { ScannedCommit } from '../../src/modules/scans/scanned-commit.entity.js';
import { Scan } from '../../src/modules/scans/scan.entity.js';
import { User } from '../../src/modules/users/user.entity.js';
import { WebhookDelivery } from '../../src/modules/webhooks/webhook-delivery.entity.js';
import {
  createEmptyTestDataSource,
  fakeFingerprint,
  Fixtures,
  violatedConstraint,
} from './helpers.js';

let dataSource: DataSource;
let runner: QueryRunner;
let fixtures: Fixtures;
let repository: RepositoryEntity;

beforeAll(async () => {
  dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
});

afterAll(async () => {
  await dataSource.destroy();
});

// Every test runs in a transaction that is rolled back, so tests do not see each other's rows.
// A violated constraint aborts the transaction, so it must be the last statement of a test
// (or run in a savepoint, see "unique keys").
beforeEach(async () => {
  runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  fixtures = new Fixtures(runner.manager);
  repository = await fixtures.repository();
});

afterEach(async () => {
  await runner.rollbackTransaction();
  await runner.release();
});

describe('finding', () => {
  it('accepts the three kinds', async () => {
    const config = { category: null, score: null, maskedPreview: null };

    await fixtures.finding(repository.id);
    await fixtures.finding(repository.id, { ...config, kind: 'committed_file' });
    await fixtures.finding(repository.id, { ...config, kind: 'gitignore', suggestions: ['.env'] });

    expect(await runner.manager.countBy(Finding, { repositoryId: repository.id })).toBe(3);
  });

  it('is unique per repository and fingerprint', async () => {
    const { fingerprint } = await fixtures.finding(repository.id);
    const other = await fixtures.repository();

    await fixtures.finding(other.id, { fingerprint });
    expect(await violatedConstraint(fixtures.finding(repository.id, { fingerprint }))).toBe(
      'uq_finding_repository_id_fingerprint',
    );
  });

  it.each([
    ['a raw secret instead of a hash', { fingerprint: 'FAKE-raw-value' }, 'ck_finding_fingerprint'],
    [
      'an upper-case hash',
      { fingerprint: fakeFingerprint().toUpperCase().replace(/^./, 'A') },
      'ck_finding_fingerprint',
    ],
    ['a secret without a preview', { maskedPreview: null }, 'ck_finding_secret_fields'],
    ['a secret without a score', { score: null }, 'ck_finding_secret_fields'],
    ['a secret without a category', { category: null }, 'ck_finding_secret_fields'],
    ['a config problem with secret fields', { kind: 'committed_file' }, 'ck_finding_secret_fields'],
    ['suggestions for a secret', { suggestions: ['.env'] }, 'ck_finding_suggestions'],
    ['a score above 1', { score: 1.01 }, 'ck_finding_score'],
    ['a negative score', { score: -0.01 }, 'ck_finding_score'],
    ['last seen before first seen', { lastSeenAt: new Date(0) }, 'ck_finding_seen'],
  ] as const)('rejects %s', async (_case, overrides, constraint) => {
    const action = fixtures.finding(repository.id, {
      ...overrides,
      suggestions: 'suggestions' in overrides ? [...overrides.suggestions] : [],
    });

    expect(await violatedConstraint(action)).toBe(constraint);
  });

  it('sorts by severity from the worst, not alphabetically', async () => {
    for (const severity of ['high', 'low', 'critical', 'medium'] as const) {
      await fixtures.finding(repository.id, { severity });
    }

    const rows = await runner.manager.find(Finding, {
      where: { repositoryId: repository.id },
      order: { severity: 'DESC' },
    });

    expect(rows.map((row) => row.severity)).toEqual(['critical', 'high', 'medium', 'low']);
  });
});

describe('finding_occurrence', () => {
  it('keeps one head row per position, whatever commit the head is at', async () => {
    const { id } = await fixtures.finding(repository.id);
    await fixtures.occurrence(id);

    const action = fixtures.occurrence(id, { commitSha: 'b'.repeat(40) });

    expect(await violatedConstraint(action)).toBe('uq_finding_occurrence_head');
  });

  it('keeps one history row per commit and position', async () => {
    const { id } = await fixtures.finding(repository.id);
    await fixtures.occurrence(id);
    await fixtures.occurrence(id, { source: 'history' });
    await fixtures.occurrence(id, { source: 'history', commitSha: 'b'.repeat(40) });

    expect(await violatedConstraint(fixtures.occurrence(id, { source: 'history' }))).toBe(
      'uq_finding_occurrence_history',
    );
  });

  it.each([
    ['a zero line', { startLine: 0 }, 'ck_finding_occurrence_start'],
    ['a zero column', { startColumn: 0 }, 'ck_finding_occurrence_start'],
    ['an end before the start', { endColumn: 6 }, 'ck_finding_occurrence_range'],
    ['a score above 1', { score: 2 }, 'ck_finding_occurrence_score'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    const { id } = await fixtures.finding(repository.id);

    expect(await violatedConstraint(fixtures.occurrence(id, overrides))).toBe(constraint);
  });

  it('accepts a multi-line secret that ends at a smaller column', async () => {
    const { id } = await fixtures.finding(repository.id);

    const saved = await fixtures.occurrence(id, { endLine: 5, endColumn: 2 });

    expect(saved.id).toBeDefined();
  });

  it('accepts the longest allowed multi-byte path', async () => {
    // Random symbols: B-tree compresses repeated ones, which would hide the key size limit.
    const path = Array.from({ length: 1024 }, () =>
      String.fromCharCode(0x400 + Math.floor(Math.random() * 0x100)),
    ).join('');
    const { id } = await fixtures.finding(repository.id);

    const saved = await fixtures.occurrence(id, { source: 'history', path });

    expect(saved.id).toBeDefined();
  });
});

describe('finding_status_change', () => {
  const transitions = FINDING_STATUSES.flatMap((from) =>
    FINDING_STATUSES.map((to) => [from, to] as const),
  );

  it.each(transitions)('agrees with canTransition on %s → %s', async (fromStatus, toStatus) => {
    const { id: findingId } = await fixtures.finding(repository.id);

    const violated = await violatedConstraint(
      runner.manager.save(
        runner.manager.create(FindingStatusChange, { findingId, fromStatus, toStatus }),
      ),
    );

    expect(violated).toBe(
      canTransition(fromStatus, toStatus) ? undefined : 'ck_finding_status_change_transition',
    );
  });
});

describe('scan', () => {
  const startedAt = new Date('2026-01-01T10:00:00Z');
  const finishedAt = new Date('2026-01-01T10:01:00Z');

  it('allows one active full scan per repository', async () => {
    await fixtures.scan(repository.id);

    expect(await violatedConstraint(fixtures.scan(repository.id, { type: 'manual' }))).toBe(
      'uq_scan_active_full',
    );
  });

  it('allows queued pushes next to a full scan, and a new full scan after the previous', async () => {
    await fixtures.scan(repository.id, { status: 'completed', startedAt, finishedAt });
    await fixtures.scan(repository.id);
    await fixtures.scan(repository.id, { type: 'incremental' });
    await fixtures.scan(repository.id, { type: 'incremental' });

    expect(await runner.manager.countBy(Scan, { repositoryId: repository.id })).toBe(4);
  });

  it('can fail before it starts', async () => {
    const scan = await fixtures.scan(repository.id, {
      status: 'failed',
      finishedAt,
      errorCode: 'repository_not_found',
    });

    expect(scan.startedAt ?? null).toBeNull();
  });

  it.each([
    ['running without a start', { status: 'running' }, 'ck_scan_started'],
    ['completed without an end', { status: 'completed', startedAt }, 'ck_scan_finished'],
    ['queued with an end', { finishedAt }, 'ck_scan_finished'],
    [
      'an end before the start',
      { status: 'completed', startedAt: finishedAt, finishedAt: startedAt },
      'ck_scan_duration',
    ],
    ['an error of a successful scan', { errorCode: 'x' }, 'ck_scan_error'],
    ['a negative counter', { filesSkipped: -1 }, 'ck_scan_counters'],
    ['a negative number of truncated files', { filesTruncated: -1 }, 'ck_scan_truncated'],
    ['a hash that is none', { rulesHash: 'x' }, 'ck_scan_rules_hash'],
  ] as const)('rejects %s', async (_case, overrides, constraint) => {
    expect(await violatedConstraint(fixtures.scan(repository.id, overrides))).toBe(constraint);
  });
});

describe('unique keys', () => {
  it('rejects the second row with the same key', async () => {
    const { manager } = runner;
    const { installationId, id: repositoryId } = repository;
    const user = await fixtures.user();
    const scan = await fixtures.scan(repositoryId);
    const inserts: [string, () => Promise<unknown>][] = [
      ['uq_app_user_github_id', () => manager.insert(User, { githubId: '900', login: 'a' })],
      [
        'uq_installation_member_installation_id_user_id',
        () =>
          manager.insert(InstallationMember, { installationId, userId: user.id, role: 'owner' }),
      ],
      [
        'uq_scanned_commit_repository_id_sha',
        () =>
          manager.insert(ScannedCommit, {
            repositoryId,
            scanId: scan.id,
            sha: 'c'.repeat(40),
            committedAt: new Date(),
          }),
      ],
      [
        'uq_custom_rule_installation_id_name',
        () => manager.insert(CustomRule, { installationId, name: 'Internal', pattern: 'int_\\w+' }),
      ],
      [
        'pk_rule_override',
        () => manager.insert(RuleOverride, { installationId, ruleId: 'jwt', enabled: false }),
      ],
      [
        'uq_ignore_path_installation',
        () => manager.insert(IgnorePath, { installationId, pattern: 'docs/' }),
      ],
      [
        'uq_ignore_path_repository',
        () => manager.insert(IgnorePath, { installationId, repositoryId, pattern: 'docs/' }),
      ],
    ];
    const deliveryId = randomUUID();
    inserts.push([
      'uq_webhook_delivery_delivery_id',
      () => manager.insert(WebhookDelivery, { deliveryId, event: 'push' }),
    ]);

    for (const [constraint, insert] of inserts) {
      await insert();
      await runner.startTransaction(); // Savepoint: `insert` does not open its own.
      expect(await violatedConstraint(insert())).toBe(constraint);
      await runner.rollbackTransaction();
    }
  });
});

describe('custom_rule', () => {
  it.each([
    ['a confidence above 1', { confidence: 1.5 }, 'ck_custom_rule_confidence'],
    ['a blank pattern', { pattern: '  ' }, 'ck_custom_rule_pattern'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    const rule = runner.manager.create(CustomRule, {
      installationId: repository.installationId,
      name: 'Internal',
      pattern: 'int_\\w+',
      ...overrides,
    });

    expect(await violatedConstraint(runner.manager.save(rule))).toBe(constraint);
  });
});

describe('notification', () => {
  it.each(['new_finding', 'finding_reopened', 'scan_completed', 'scan_failed'] as const)(
    'of type %s requires its target',
    async (type) => {
      const { id: userId } = await fixtures.user();

      const action = runner.manager.save(runner.manager.create(Notification, { userId, type }));

      expect(await violatedConstraint(action)).toBe('ck_notification_target');
    },
  );
});

describe('deletes', () => {
  it('removing an installation removes everything that belongs to it', async () => {
    const finding = await fixtures.finding(repository.id);
    await fixtures.occurrence(finding.id);
    await fixtures.scan(repository.id);

    await runner.manager.delete(Installation, repository.installationId);

    expect(await runner.manager.countBy(Finding, { id: finding.id })).toBe(0);
    expect(await runner.manager.countBy(FindingOccurrence, { findingId: finding.id })).toBe(0);
    expect(await runner.manager.countBy(Scan, { repositoryId: repository.id })).toBe(0);
  });

  it('removing a user keeps the audit trail and the scans', async () => {
    const user = await fixtures.user();
    const scan = await fixtures.scan(repository.id, { requestedById: user.id });
    const finding = await fixtures.finding(repository.id);
    await runner.manager.insert(FindingStatusChange, {
      findingId: finding.id,
      fromStatus: 'open',
      toStatus: 'resolved',
      changedById: user.id,
    });

    await runner.manager.delete(User, user.id);

    const change = await runner.manager.findOneByOrFail(FindingStatusChange, {
      findingId: finding.id,
    });
    expect(change.changedById).toBeNull();
    expect((await runner.manager.findOneByOrFail(Scan, { id: scan.id })).requestedById).toBeNull();
  });

  it('removing a scan keeps the occurrences it found', async () => {
    const scan = await fixtures.scan(repository.id);
    const finding = await fixtures.finding(repository.id);
    const occurrence = await fixtures.occurrence(finding.id, { scanId: scan.id });

    await runner.manager.delete(Scan, scan.id);

    const kept = await runner.manager.findOneByOrFail(FindingOccurrence, { id: occurrence.id });
    expect(kept.scanId).toBeNull();
  });
});
