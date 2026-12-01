import { compileProgram, type Program, RegexTooLargeError } from './compiler.js';
import { isNullable, parseRegex, UnsupportedRegexError } from './parser.js';
import { PikeVm, type StepBudget, type VmMatch } from './pike-vm.js';

export interface LinearPatternOptions {
  readonly ignoreCase?: boolean;
  /** Largest allowed program, in instructions. */
  readonly maxSize: number;
}

export type LinearPatternError = 'invalid-syntax' | 'unsupported-syntax' | 'pattern-too-complex';

export type LinearPatternResult =
  | { readonly ok: true; readonly pattern: LinearPattern }
  | { readonly ok: false; readonly error: LinearPatternError };

function isValidSyntax(source: string): boolean {
  try {
    // The expression is never run.
    return new RegExp(source) instanceof RegExp;
  } catch {
    return false;
  }
}

/**
 * A regular expression that is matched in O(m·n) for a program of m instructions and a text of n
 * characters, whatever the pattern is. The matches are those of `RegExp`.
 */
export class LinearPattern {
  readonly source: string;
  readonly ignoreCase: boolean;
  readonly groupCount: number;
  /** The pattern can match an empty string. */
  readonly isNullable: boolean;
  /** Number of instructions. */
  readonly size: number;
  readonly #vm: PikeVm;

  private constructor(
    source: string,
    ignoreCase: boolean,
    groupCount: number,
    nullable: boolean,
    program: Program,
  ) {
    this.source = source;
    this.ignoreCase = ignoreCase;
    this.groupCount = groupCount;
    this.isNullable = nullable;
    this.size = program.length;
    this.#vm = new PikeVm(program, nullable);
  }

  static compile(source: string, options: LinearPatternOptions): LinearPatternResult {
    const ignoreCase = options.ignoreCase ?? false;
    if (!isValidSyntax(source)) {
      return { ok: false, error: 'invalid-syntax' };
    }
    try {
      const { root, groupCount } = parseRegex(source);
      const program = compileProgram(root, ignoreCase, options.maxSize);
      return {
        ok: true,
        pattern: new LinearPattern(source, ignoreCase, groupCount, isNullable(root), program),
      };
    } catch (error) {
      if (error instanceof UnsupportedRegexError) {
        return { ok: false, error: 'unsupported-syntax' };
      }
      if (error instanceof RegexTooLargeError) {
        return { ok: false, error: 'pattern-too-complex' };
      }
      throw error;
    }
  }

  /** Like `text.matchAll` with the `g` flag. Stops early when the budget is spent. */
  *matchAll(text: string, budget: StepBudget): Generator<VmMatch> {
    let from = 0;
    while (from <= text.length) {
      const match = this.#vm.find(text, from, budget);
      if (!match) {
        return;
      }
      yield match;
      from = match.end > match.start ? match.end : match.end + 1;
    }
  }

  test(text: string): boolean {
    return this.#vm.find(text, 0, { remaining: Infinity }) !== null;
  }
}
