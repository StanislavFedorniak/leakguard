import { createHash, randomUUID } from 'node:crypto';
import { DataSource, type EntityManager, QueryFailedError } from 'typeorm';
import { buildDataSourceOptions } from '../../src/database/data-source-options.js';
import { Finding } from '../../src/modules/findings/finding.entity.js';
import { FindingOccurrence } from '../../src/modules/findings/finding-occurrence.entity.js';
import { Installation } from '../../src/modules/installations/installation.entity.js';
import { RepositoryEntity } from '../../src/modules/repositories/repository.entity.js';
import { Scan } from '../../src/modules/scans/scan.entity.js';
import { User } from '../../src/modules/users/user.entity.js';

/**
 * The tests drop the whole schema, so they run only against a database whose name
 * ends with `_test`: a wrong variable must not wipe real data.
 */
export function requireTestDatabaseUrl(url: string | undefined): string {
  if (!url) {
    throw new Error('TEST_DATABASE_URL is not set');
  }
  if (!new URL(url).pathname.endsWith('_test')) {
    throw new Error('TEST_DATABASE_URL must point to a database whose name ends with "_test"');
  }
  return url;
}

/** Connects to the test database and drops everything in it. */
export async function createEmptyTestDataSource(): Promise<DataSource> {
  const url = requireTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  const dataSource = await new DataSource(buildDataSourceOptions(url)).initialize();
  await dataSource.query('DROP SCHEMA public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  return dataSource;
}

/** Name of the constraint or unique index that rejected the statement. */
export async function violatedConstraint(action: Promise<unknown>): Promise<string | undefined> {
  try {
    await action;
  } catch (error) {
    if (error instanceof QueryFailedError) {
      return 'constraint' in error.driverError
        ? String(error.driverError.constraint)
        : error.message;
    }
    throw error;
  }
  return undefined;
}

let nextGithubId = 1;

function githubId(): string {
  return String(nextGithubId++);
}

/** A hash-shaped value; not derived from any real secret. */
export function fakeFingerprint(): string {
  return createHash('sha256').update(randomUUID()).digest('hex');
}

/** Inserts valid rows; `overrides` lets a test break exactly one property. */
export class Fixtures {
  constructor(private readonly manager: EntityManager) {}

  user(overrides: Partial<User> = {}): Promise<User> {
    return this.manager.save(
      this.manager.create(User, { githubId: githubId(), login: 'octocat', ...overrides }),
    );
  }

  installation(): Promise<Installation> {
    return this.manager.save(
      this.manager.create(Installation, {
        githubId: githubId(),
        accountLogin: 'octo-org',
        accountType: 'organization',
      }),
    );
  }

  async repository(installation?: Installation): Promise<RepositoryEntity> {
    const owner = installation ?? (await this.installation());
    return this.manager.save(
      this.manager.create(RepositoryEntity, {
        githubId: githubId(),
        installationId: owner.id,
        fullName: 'octo-org/demo',
        defaultBranch: 'main',
        isPrivate: false,
      }),
    );
  }

  scan(repositoryId: string, overrides: Partial<Scan> = {}): Promise<Scan> {
    return this.manager.save(
      this.manager.create(Scan, { repositoryId, type: 'initial', ...overrides }),
    );
  }

  finding(repositoryId: string, overrides: Partial<Finding> = {}): Promise<Finding> {
    const now = new Date();
    return this.manager.save(
      this.manager.create(Finding, {
        repositoryId,
        kind: 'secret',
        fingerprint: fakeFingerprint(),
        ruleId: 'github-token',
        category: 'vcs-token',
        severity: 'critical',
        score: 0.9,
        maskedPreview: 'ghp_****FAKE',
        firstSeenAt: now,
        lastSeenAt: now,
        ...overrides,
      }),
    );
  }

  occurrence(
    findingId: string,
    overrides: Partial<FindingOccurrence> = {},
  ): Promise<FindingOccurrence> {
    return this.manager.save(
      this.manager.create(FindingOccurrence, {
        findingId,
        source: 'head',
        commitSha: 'a'.repeat(40),
        path: '.env',
        startLine: 1,
        startColumn: 7,
        endLine: 1,
        endColumn: 47,
        ruleId: 'github-token',
        score: 0.9,
        severity: 'critical',
        ...overrides,
      }),
    );
  }
}
