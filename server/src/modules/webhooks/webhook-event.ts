/** The little we take from a webhook. Everything else is read from GitHub afterwards. */
export interface WebhookEvent {
  readonly event: string;
  readonly action: string | null;
  readonly installationGithubId: string | null;
  /** Only for a push. */
  readonly repositoryGithubId: string | null;
  /** Only for a withdrawn authorization. */
  readonly userGithubId: string | null;
  /** Whether the worker has to do something. */
  readonly actionable: boolean;
}

/** The events after which the state of an installation has to be read again. */
export const INSTALLATION_EVENTS: ReadonlySet<string> = new Set([
  'installation',
  'installation_repositories',
]);

export const AUTHORIZATION_EVENT = 'github_app_authorization';

export const PUSH_EVENT = 'push';

const EVENT_NAME = /^[a-z_]{1,64}$/;

export class InvalidWebhookError extends Error {
  constructor() {
    // No details: they might quote the payload.
    super('Invalid webhook');
    this.name = 'InvalidWebhookError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseObject(body: Buffer): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    throw new InvalidWebhookError();
  }
  if (!isRecord(value)) {
    throw new InvalidWebhookError();
  }
  return value;
}

function idOf(value: unknown): string | null {
  const id = isRecord(value) ? value.id : undefined;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
}

/**
 * Whether the push changed the default branch. These fields only filter signals and are not kept:
 * what there is to scan is read from GitHub.
 */
function isDefaultBranchPush(payload: Record<string, unknown>): boolean {
  const branch = isRecord(payload.repository) ? payload.repository.default_branch : undefined;
  return (
    typeof branch === 'string' &&
    branch !== '' &&
    payload.ref === `refs/heads/${branch}` &&
    payload.deleted !== true
  );
}

/** Throws `InvalidWebhookError` when a known event lacks what we need. */
export function parseWebhook(event: string | undefined, body: Buffer): WebhookEvent {
  if (!event || !EVENT_NAME.test(event)) {
    throw new InvalidWebhookError();
  }
  const payload = parseObject(body);
  const action =
    typeof payload.action === 'string' && EVENT_NAME.test(payload.action) ? payload.action : null;
  const installationGithubId = idOf(payload.installation);
  const ignored: WebhookEvent = {
    event,
    action,
    installationGithubId,
    repositoryGithubId: null,
    userGithubId: null,
    actionable: false,
  };

  if (INSTALLATION_EVENTS.has(event)) {
    if (!installationGithubId) {
      throw new InvalidWebhookError();
    }
    return { ...ignored, actionable: true };
  }
  if (event === AUTHORIZATION_EVENT && action === 'revoked') {
    const userGithubId = idOf(payload.sender);
    if (!userGithubId) {
      throw new InvalidWebhookError();
    }
    return { ...ignored, userGithubId, actionable: true };
  }
  if (event === PUSH_EVENT && isDefaultBranchPush(payload)) {
    const repositoryGithubId = idOf(payload.repository);
    if (!installationGithubId || !repositoryGithubId) {
      throw new InvalidWebhookError();
    }
    return { ...ignored, repositoryGithubId, actionable: true };
  }
  return ignored;
}
