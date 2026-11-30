import type { InstallationList, Page, RepositorySummary } from '@leakguard/shared';
import request from 'supertest';
import type {
  GitHubInstallation,
  GitHubInstallationAccess,
  GitHubRepository,
} from '../../src/modules/github/github-types.js';
import type { TestApp } from '../auth/test-app.js';

export const API = '/api/v1';

let nextAddress = 1;
let nextId = 1000;

export function newId(): string {
  nextId += 1;
  return String(nextId);
}

export function organization(overrides: Partial<GitHubInstallation> = {}): GitHubInstallation {
  return {
    githubId: newId(),
    accountId: newId(),
    accountLogin: 'octo-org',
    accountType: 'organization',
    suspendedAt: null,
    ...overrides,
  };
}

export function repo(name: string, overrides: Partial<GitHubRepository> = {}): GitHubRepository {
  return {
    githubId: newId(),
    fullName: `octo-org/${name}`,
    defaultBranch: 'main',
    isPrivate: true,
    pushedAt: null,
    ...overrides,
  };
}

export const admin = (item: GitHubRepository) => ({ ...item, isAdmin: true });
export const reader = (item: GitHubRepository) => ({ ...item, isAdmin: false });

export interface Client {
  agent: ReturnType<typeof request.agent>;
  location: string | undefined;
}

/** Signs in as the user with this GitHub id, who can access exactly `access`. */
export async function signInTo(
  test: TestApp,
  githubId: string,
  access: GitHubInstallationAccess[],
  agent = request.agent(test.baseUrl),
): Promise<Client> {
  nextAddress += 1;
  const address = `10.1.${Math.floor(nextAddress / 200)}.${nextAddress % 200}`;
  test.github.profile = { githubId, login: `user-${githubId}`, avatarUrl: null };
  test.github.access = access;
  const start = await agent
    .get(`${API}/auth/github?installation_id=999&setup_action=install`)
    .set('X-Forwarded-For', address)
    .expect(302);
  const params = new URL(start.headers.location ?? '').searchParams;
  const callback = await agent
    .get(`${API}/auth/github/callback`)
    .set('X-Forwarded-For', address)
    .query({ code: params.get('code'), state: params.get('state') });
  return { agent, location: callback.headers.location };
}

export async function repositories({ agent }: Client, query: Record<string, string> = {}) {
  const response = await agent.get(`${API}/repositories`).query(query).expect(200);
  const body: Page<RepositorySummary> = response.body;
  return body;
}

export async function names(client: Client, query: Record<string, string> = {}): Promise<string[]> {
  return (await repositories(client, query)).items.map(({ fullName }) => fullName);
}

export async function installations({ agent }: Client): Promise<InstallationList> {
  const response = await agent.get(`${API}/installations`).expect(200);
  const body: InstallationList = response.body;
  return body;
}

export async function roles(client: Client): Promise<string[]> {
  return (await installations(client)).items.map(({ role }) => role);
}
