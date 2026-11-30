import { describe, expect, it } from 'vitest';
import { InvalidWebhookError, parseWebhook } from './webhook-event.js';

const json = (value: unknown): Buffer => Buffer.from(JSON.stringify(value));

describe('parseWebhook', () => {
  it.each(['installation', 'installation_repositories'])(
    'takes only the action and the installation of %s',
    (event) => {
      const body = json({
        action: 'added',
        installation: { id: 7, account: { login: 'x' } },
        sender: { id: 5 },
        repositories_added: [{ id: 1 }],
      });

      expect(parseWebhook(event, body)).toEqual({
        event,
        action: 'added',
        installationGithubId: '7',
        userGithubId: null,
        actionable: true,
      });
    },
  );

  it('takes the user of a withdrawn authorization', () => {
    const body = json({ action: 'revoked', sender: { id: 5, login: 'x' } });

    expect(parseWebhook('github_app_authorization', body)).toEqual({
      event: 'github_app_authorization',
      action: 'revoked',
      installationGithubId: null,
      userGithubId: '5',
      actionable: true,
    });
  });

  it.each([
    ['ping', { zen: 'x' }],
    ['push', { installation: { id: 7 }, sender: { id: 5 } }],
    ['github_app_authorization', { action: 'other', sender: { id: 5 } }],
  ])('leaves %s without action and without a user', (event, payload) => {
    expect(parseWebhook(event, json(payload))).toMatchObject({
      actionable: false,
      userGithubId: null,
    });
  });

  it.each([1, '', 'x'.repeat(65), 'Added now', "'; DROP TABLE x"])(
    'does not keep the action %j',
    (action) => {
      expect(parseWebhook('ping', json({ action })).action).toBeNull();
    },
  );

  it.each([undefined, 0, -1, 1.5, '7', null, {}, Number.MAX_SAFE_INTEGER + 1])(
    'rejects the id %j',
    (id) => {
      expect(() => parseWebhook('installation', json({ installation: { id } }))).toThrow(
        InvalidWebhookError,
      );
      expect(() =>
        parseWebhook('github_app_authorization', json({ action: 'revoked', sender: { id } })),
      ).toThrow(InvalidWebhookError);
    },
  );

  it.each([undefined, '', 'Push', 'a-b', 'x'.repeat(65)])('rejects the event %j', (event) => {
    expect(() => parseWebhook(event, json({}))).toThrow(InvalidWebhookError);
  });

  it.each(['', '{', 'null', '1', '"text"'])('rejects the body %j', (body) => {
    expect(() => parseWebhook('ping', Buffer.from(body))).toThrow(InvalidWebhookError);
  });

  it('does not quote the body in the error', () => {
    let error: unknown;
    try {
      parseWebhook('ping', Buffer.from('{"a": FAKE-MARKER'));
    } catch (caught) {
      error = caught;
    }

    expect(error).toMatchObject({ message: 'Invalid webhook' });
    expect(error).not.toHaveProperty('cause');
  });
});
