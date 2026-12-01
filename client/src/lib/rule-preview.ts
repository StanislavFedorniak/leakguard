import {
  BUILTIN_RULES,
  compileCustomRule,
  createDetector,
  DEFAULT_MIN_SCORE,
} from '@leakguard/detector';
import type { SaveCustomRule, Severity } from '@leakguard/shared';

export const MAX_SAMPLE_LENGTH = 5000;
/** A tenth of the limit of a scan: the preview runs while the user types. */
const MAX_STEPS = 2_000_000;

export type RuleMatch = {
  line: number;
  start: number;
  end: number;
  severity: Severity;
  score: number;
  /** Enough for a finding. */
  isReported: boolean;
};

export type RulePreview = {
  matches: RuleMatch[];
  /** The path is never scanned, whatever the rules are. */
  isIgnored: boolean;
  /** A step limit or too long lines: there may be more matches. */
  isIncomplete: boolean;
};

/**
 * What the rule alone finds in a sample. Matches with a score that is too low are listed too: they
 * tell why a rule reports nothing. Null when the pattern is not valid.
 */
export function previewRule(
  rule: SaveCustomRule,
  path: string,
  content: string,
): RulePreview | null {
  const compiled = compileCustomRule({ ...rule, id: 'draft' });
  if (!compiled.ok) {
    return null;
  }
  const detector = createDetector({
    customRules: [compiled.rule],
    disabledRuleIds: BUILTIN_RULES.map(({ id }) => id),
    minScore: 0,
    maxSteps: MAX_STEPS,
  });
  const { detections, skipped, skippedLongLines, exhausted } = detector.scan({ path, content });
  return {
    matches: detections.map(({ line, startOffset, endOffset, severity, score }) => ({
      line,
      start: startOffset,
      end: endOffset,
      severity,
      score,
      isReported: score >= DEFAULT_MIN_SCORE,
    })),
    isIgnored: skipped === 'ignored-path',
    isIncomplete: exhausted || skippedLongLines > 0 || skipped === 'binary',
  };
}

export type Segment = { start: number; text: string; match: RuleMatch | null };

/** Cuts a text into matches and what is between them. The matches are ordered and do not overlap. */
export function toSegments(text: string, matches: readonly RuleMatch[]): Segment[] {
  const segments: Segment[] = [];
  let position = 0;
  const push = (end: number, match: RuleMatch | null) => {
    if (end > position) {
      segments.push({ start: position, text: text.slice(position, end), match });
      position = end;
    }
  };
  for (const match of matches) {
    push(match.start, null);
    push(match.end, match);
  }
  push(text.length, null);
  return segments;
}
