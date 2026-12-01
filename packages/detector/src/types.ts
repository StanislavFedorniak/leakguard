import type { CredentialClass, Severity } from '@leakguard/shared';
import type { LinearPattern } from './regex/linear-pattern.js';
import type { StepBudget } from './regex/pike-vm.js';
import type { SecretValue } from './secret-value.js';

/** A single file (or any text blob) to scan. */
export interface ScanInput {
  /** Repository-relative path. Used for context heuristics only. */
  readonly path: string;
  readonly content: string;
  /** Steps left for the linear patterns of all inputs together; what is taken is subtracted. */
  readonly sharedSteps?: StepBudget;
}

export type RuleCategory =
  | 'vcs-token'
  | 'cloud-key'
  | 'payment-key'
  | 'chat-token'
  | 'jwt'
  | 'private-key'
  | 'connection-string'
  | 'generic'
  | 'custom';

export type RuleSource = 'builtin' | 'custom';

export type { CredentialClass } from '@leakguard/shared';

/** Where the credential was found: a secrets/config file, other code, or tests and docs. */
export type LocationClass = 'secrets' | 'code' | 'test';

/** A detection rule: a regular expression plus metadata used for scoring. */
export interface RuleDefinition {
  /** Stable identifier. Also used as an i18n key for remediation advice on the client. */
  readonly id: string;
  readonly category: RuleCategory;
  readonly source: RuleSource;
  /**
   * Pattern to search for. A `RegExp` is recompiled with the `g` and `d` flags, so callers do
   * not need to set them. Patterns of users are linear: backtracking would let one block the worker.
   */
  readonly pattern: RegExp | LinearPattern;
  /** Capture group that holds the secret itself. Defaults to the whole match (0). */
  readonly secretGroup?: number;
  /**
   * Capture group with the name the secret is assigned to. Names that cannot hold
   * a secret (`tokenTtl`, `secretName`) are discarded, see `isNonSecretName`.
   */
  readonly nameGroup?: number;
  /** The rule runs only on paths (normalized, lower-case) that match this pattern. */
  readonly pathPattern?: RegExp;
  /** Credential class for severity; `by-name` derives it from `nameGroup`. */
  readonly credentialClass: CredentialClass | 'by-name';
  /**
   * Lower-case substrings at least one of which must be present for the rule
   * to run on a file or a line. A cheap pre-filter that skips most regex work.
   */
  readonly keywords?: readonly string[];
  /** Prior confidence that a match of this pattern is a real secret, in [0, 1]. */
  readonly confidence: number;
  /** Known token prefixes kept visible in the masked preview (e.g. `ghp_`). */
  readonly knownPrefixes?: readonly string[];
  /** Hard gate: matches with lower Shannon entropy (bits per character) are discarded. */
  readonly minEntropy?: number;
  /** The pattern may span several lines (e.g. PEM blocks); it runs on the whole content. */
  readonly multiline?: boolean;
}

/** Normalized signals, each in [0, 1], that feed the scoring model. */
export interface SignalVector {
  /** Prior confidence of the rule that matched. */
  readonly ruleConfidence: number;
  /** Normalized Shannon entropy of the secret. */
  readonly entropy: number;
  /** The file path looks like a configuration or secrets file. */
  readonly sensitivePath: number;
  /** A secret-like variable name precedes the value. */
  readonly keyword: number;
  /** The file path looks like a test, fixture or example. */
  readonly testPath: number;
  /** The value looks like a placeholder or a reference to another variable. */
  readonly placeholder: number;
}

export type SignalName = keyof SignalVector;

/** Weights wᵢ of the linear scoring model `score = Σ wᵢ·sᵢ`. */
export type ScoringWeights = Readonly<Record<SignalName, number>>;

/** One detected secret occurrence. */
export interface Detection {
  readonly ruleId: string;
  readonly category: RuleCategory;
  /** `SEVERITY_MATRIX[credentialClass][location]`; independent of the score. */
  readonly severity: Severity;
  readonly credentialClass: CredentialClass;
  readonly location: LocationClass;
  /** Confidence that this is a secret, in [0, 1]. */
  readonly score: number;
  readonly signals: SignalVector;
  /** 1-based line of the first character of the secret. */
  readonly line: number;
  /** 1-based column of the first character of the secret. */
  readonly column: number;
  /** 1-based line of the character right after the secret. */
  readonly endLine: number;
  /** 1-based column of the character right after the secret (exclusive end). */
  readonly endColumn: number;
  /** 0-based offsets of the secret in the content, `[start, end)`. */
  readonly startOffset: number;
  readonly endOffset: number;
  /** Safe preview, e.g. `ghp_****abcd`. */
  readonly maskedPreview: string;
  /** The raw secret. Lives only in memory: it never serializes to JSON or strings. */
  readonly secret: SecretValue;
}

export type SkipReason = 'ignored-path' | 'binary' | 'too-large';

export interface ScanResult {
  readonly detections: Detection[];
  /** Why the input was not scanned at all, or `null` when it was scanned. */
  readonly skipped: SkipReason | null;
  /** Lines skipped because they exceed `maxLineLength` (minified code, data blobs). */
  readonly skippedLongLines: number;
  /** The step budget of the linear patterns was spent, so some of them did not see everything. */
  readonly exhausted: boolean;
}

export interface DetectorOptions {
  /** Built-in rule identifiers to switch off. */
  readonly disabledRuleIds?: readonly string[];
  /** User-defined ignore paths in `.gitignore` syntax (see `IgnoreMatcher`). */
  readonly ignorePatterns?: readonly string[];
  /** Additional rules, typically compiled with `compileCustomRule`. */
  readonly customRules?: readonly RuleDefinition[];
  readonly weights?: Partial<ScoringWeights>;
  /** Detections with a lower score are dropped. */
  readonly minScore?: number;
  /** Inputs longer than this (in characters) are skipped. */
  readonly maxContentLength?: number;
  /** Lines longer than this (in characters) are not matched by single-line rules. */
  readonly maxLineLength?: number;
  /** Steps all linear patterns together may take on one input. */
  readonly maxSteps?: number;
}
