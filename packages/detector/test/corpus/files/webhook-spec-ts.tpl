const secret = 'test-webhook-secret';
const signature = 'sha256=<<value:sha256>>';

describe('WebhookController', () => {
  it('rejects a bad signature', () => {
    expect(verify(secret, '{}', signature)).toBe(false);
  });
});
