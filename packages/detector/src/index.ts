/**
 * LeakGuard detection engine.
 *
 * Must not depend on Node.js or browser-specific APIs: the same code runs
 * in the scan worker and in the client-side "Check text" page.
 */
export type {
  CredentialClass,
  Detection,
  DetectorOptions,
  LocationClass,
  RuleCategory,
  RuleDefinition,
  RuleSource,
  ScanInput,
  ScanResult,
  ScoringWeights,
  SignalName,
  SignalVector,
  SkipReason,
} from './types.js';
export { ENGINE_VERSION } from './version.js';
export { LinearPattern } from './regex/linear-pattern.js';
export type {
  LinearPatternError,
  LinearPatternOptions,
  LinearPatternResult,
} from './regex/linear-pattern.js';
export type { StepBudget, VmMatch } from './regex/pike-vm.js';
export { patternLiterals } from './regex/pattern-literals.js';
export { SecretValue } from './secret-value.js';
export { BUILTIN_RULES } from './rules/builtin.js';
export {
  compileCustomRule,
  DEFAULT_CUSTOM_CONFIDENCE,
  MAX_CUSTOM_PATTERN_LENGTH,
  MAX_CUSTOM_PROGRAM_SIZE,
} from './rules/custom.js';
export type { CompileResult, CustomRuleError, CustomRuleInput } from './rules/custom.js';
export { detectCharset, entropySignal, maxEntropy, shannonEntropy } from './entropy.js';
export type { Charset } from './entropy.js';
export {
  isIgnoredByDefault,
  isNonSecretName,
  keywordSignal,
  normalizePath,
  pathSignals,
  placeholderSignal,
} from './context.js';
export type { PathSignals } from './context.js';
export { computeScore, DEFAULT_MIN_SCORE, DEFAULT_WEIGHTS, SIGNAL_NAMES } from './scoring.js';
export {
  credentialClassOf,
  credentialClassOfName,
  locationClassOf,
  SEVERITY_MATRIX,
  severityOf,
} from './severity.js';
export { maskSecret } from './mask.js';
export {
  createDetector,
  DEFAULT_MAX_CONTENT_LENGTH,
  DEFAULT_MAX_LINE_LENGTH,
  DEFAULT_MAX_STEPS,
  resolveOverlaps,
  scanText,
} from './scanner.js';
export type { Detector } from './scanner.js';
export { createLocalFingerprinter, fingerprintSecret, normalizeSecret } from './fingerprint.js';
export type { Fingerprinter } from './fingerprint.js';
export { createFindingAggregator, groupDetections, severityRank } from './findings.js';
export type {
  FindingAggregator,
  FindingCandidate,
  FindingOccurrence,
  GroupOptions,
  LocatedDetection,
} from './findings.js';
export {
  globToRegexSource,
  IgnoreMatcher,
  MAX_IGNORE_PATTERN_LENGTH,
  MAX_IGNORE_WILDCARDS,
  parseIgnoreLine,
  toRepoPath,
  validateIgnorePattern,
} from './ignore.js';
export type { IgnoreOptions, IgnorePatternError, IgnoreRule } from './ignore.js';
export {
  checkGitignore,
  classifySensitiveFile,
  CONFIG_RULE_IDS,
  findCommittedSensitiveFiles,
} from './config-files.js';
export type { ConfigFileIssue, ConfigIssueKind, SensitiveFileKind } from './config-files.js';
export { parsePatch, scanPatch } from './patch.js';
export type { ParsedPatch, PatchScanResult } from './patch.js';
