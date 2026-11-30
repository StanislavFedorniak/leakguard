import { generateKeyPairSync } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import {
  GITHUB_APP_CLIENT,
  type GitHubAppClient,
  GitHubAppError,
} from '../../src/modules/github/github-app-client.js';
import type {
  GitHubInstallation,
  GitHubRepository,
} from '../../src/modules/github/github-types.js';
import { CONTENT_SOURCE } from '../../src/modules/github/content-source.js';
import type { TestApp } from '../auth/test-app.js';
import { FakeContentSource } from './fake-content-source.js';

export const FINGERPRINT_PEPPER = 'fake-pepper-'.repeat(3);

/** What GitHub tells the app. An installation that is not here does not exist. */
export class FakeGitHubApp implements GitHubAppClient {
  readonly installations = new Map<string, GitHubInstallation | GitHubAppError>();
  readonly lists = new Map<string, GitHubRepository[] | GitHubAppError>();

  /** Makes GitHub report the installation with these repositories. */
  install(installation: GitHubInstallation, list: GitHubRepository[] | GitHubAppError): void {
    this.installations.set(installation.githubId, installation);
    this.lists.set(installation.githubId, list);
  }

  uninstall({ githubId }: GitHubInstallation): void {
    this.installations.delete(githubId);
    this.lists.delete(githubId);
  }

  reset(): void {
    this.installations.clear();
    this.lists.clear();
  }

  findInstallation(id: string): Promise<GitHubInstallation | null> {
    const found = this.installations.get(id) ?? null;
    return found instanceof GitHubAppError ? Promise.reject(found) : Promise.resolve(found);
  }

  listInstallationIds(): Promise<string[]> {
    return Promise.resolve([...this.installations.keys()]);
  }

  listAllRepositories(id: string): Promise<GitHubRepository[]> {
    const list = this.lists.get(id) ?? new GitHubAppError('unavailable');
    return Array.isArray(list) ? Promise.resolve(list) : Promise.reject(list);
  }
}

export interface TestWorker {
  readonly module: TestingModule;
  readonly github: FakeGitHubApp;
  readonly source: FakeContentSource;
}

/**
 * The real worker with a fake GitHub. Compiled but not started: call `module.init()` to take jobs.
 * Uses the environment and the log of the application.
 */
export async function createTestWorker({ app }: TestApp): Promise<TestWorker> {
  process.env.GITHUB_APP_PRIVATE_KEY = Buffer.from(
    generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      type: 'pkcs1',
      format: 'pem',
    }),
  ).toString('base64');
  process.env.FINGERPRINT_PEPPER = FINGERPRINT_PEPPER;
  process.env.SCAN_MAX_FILES = '20';
  process.env.SCAN_PUSH_DELAY_MS = '50';
  // The environment is validated when the module is loaded, so it is imported only now.
  const { WorkerModule } = await import('../../src/worker.module.js');
  const github = new FakeGitHubApp();
  const source = new FakeContentSource();
  const module = await Test.createTestingModule({ imports: [WorkerModule] })
    .overrideProvider(GITHUB_APP_CLIENT)
    .useValue(github)
    .overrideProvider(CONTENT_SOURCE)
    .useValue(source)
    // Otherwise the testing module would replace the log of the application as well.
    .setLogger(app.get(Logger))
    .compile();
  return { module, github, source };
}
