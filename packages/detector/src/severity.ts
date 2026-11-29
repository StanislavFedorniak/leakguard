/**
 * Severity model: severity = M[credential class][location class].
 *
 * The score answers "is this a secret?" and only gates detection. Severity answers
 * a different question, "how bad is the leak?", which depends on what the credential
 * opens and on where it was committed, not on how confident the detector is.
 */
import type { Severity } from '@leakguard/shared';
import type { PathSignals } from './context.js';
import type { CredentialClass, LocationClass, RuleDefinition } from './types.js';

export const SEVERITY_MATRIX: Readonly<
  Record<CredentialClass, Readonly<Record<LocationClass, Severity>>>
> = {
  broad: { secrets: 'critical', code: 'high', test: 'low' },
  limited: { secrets: 'high', code: 'medium', test: 'low' },
  'test-mode': { secrets: 'medium', code: 'medium', test: 'low' },
};

/** Names of credentials that usually open a whole service or sign its tokens. */
const BROAD_NAME =
  /(passw(?:or)?d|pwd|secret|credential|(?:signing|encryption|private|access|auth)[_-]?key)/i;
/** A webhook secret only verifies one callback, although its name says "secret". */
const LIMITED_NAME = /webhook/i;

/** Credential class of a value known only by its variable name (`DB_PASSWORD`, `mapsApiKey`). */
export function credentialClassOfName(name: string): CredentialClass {
  return BROAD_NAME.test(name) && !LIMITED_NAME.test(name) ? 'broad' : 'limited';
}

/** Credential class of a match: fixed by the rule or derived from the captured name. */
export function credentialClassOf(rule: RuleDefinition, name: string | undefined): CredentialClass {
  return rule.credentialClass === 'by-name'
    ? credentialClassOfName(name ?? '')
    : rule.credentialClass;
}

/** Tests and docs win over sensitive names, like in `pathSignals`. */
export function locationClassOf(paths: PathSignals): LocationClass {
  if (paths.testPath > 0) {
    return 'test';
  }
  return paths.sensitivePath > 0 ? 'secrets' : 'code';
}

export function severityOf(credential: CredentialClass, location: LocationClass): Severity {
  return SEVERITY_MATRIX[credential][location];
}
