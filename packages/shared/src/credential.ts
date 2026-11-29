/**
 * What a leaked credential opens: `broad` (whole service or account), `limited`
 * (one API, one channel, one session) or `test-mode` (no production data).
 */
export const CREDENTIAL_CLASSES = ['broad', 'limited', 'test-mode'] as const;

export type CredentialClass = (typeof CREDENTIAL_CLASSES)[number];
