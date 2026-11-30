/** The little we take from a webhook. Everything else is read from GitHub afterwards. */
export interface WebhookEvent {
  readonly event: string;
  readonly action: string | null;
  readonly installationGithubId: string | null;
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

/** Throws `InvalidWebhookError` when a known event lacks what we need. */
export function parseWebhook(event: string | undefined, body: Buffer): WebhookEvent {
  if (!event || !EVENT_NAME.test(event)) {
    throw new InvalidWebhookError();
  }
  const payload = parseObject(body);
  const action =
    typeof payload.action === 'string' && EVENT_NAME.test(payload.action) ? payload.action : null;
  const installationGithubId = idOf(payload.installation);

  if (INSTALLATION_EVENTS.has(event)) {
    if (!installationGithubId) {
      throw new InvalidWebhookError();
    }
    return { event, action, installationGithubId, userGithubId: null, actionable: true };
  }
  if (event === AUTHORIZATION_EVENT && action === 'revoked') {
    const userGithubId = idOf(payload.sender);
    if (!userGithubId) {
      throw new InvalidWebhookError();
    }
    return { event, action, installationGithubId, userGithubId, actionable: true };
  }
  return { event, action, installationGithubId, userGithubId: null, actionable: false };
}
