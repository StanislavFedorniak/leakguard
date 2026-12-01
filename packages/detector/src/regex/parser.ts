import { type CharRange, complement, DIGITS, LINE_TERMINATORS, SPACE, WORD } from './char-set.js';

export type AssertionKind = 'start' | 'end' | 'boundary' | 'not-boundary';

export type RegexNode =
  | { readonly type: 'chars'; readonly ranges: readonly CharRange[]; readonly negated: boolean }
  | { readonly type: 'assertion'; readonly kind: AssertionKind }
  | { readonly type: 'sequence'; readonly items: readonly RegexNode[] }
  | { readonly type: 'choice'; readonly items: readonly RegexNode[] }
  /** Capture groups are numbered from 1; null does not capture. */
  | { readonly type: 'group'; readonly index: number | null; readonly body: RegexNode }
  | RepeatNode;

export interface RepeatNode {
  readonly type: 'repeat';
  readonly body: RegexNode;
  readonly min: number;
  /** `Infinity` for an open upper bound. */
  readonly max: number;
  readonly greedy: boolean;
}

export interface ParsedRegex {
  readonly root: RegexNode;
  readonly groupCount: number;
}

/** The pattern is valid but outside of the subset that has a linear-time implementation. */
export class UnsupportedRegexError extends Error {
  constructor(what: string) {
    super(`Unsupported: ${what}`);
    this.name = 'UnsupportedRegexError';
  }
}

const COUNTED = /^\{(\d+)(,(\d*))?\}/;

const CONTROL_ESCAPES: ReadonlyMap<string, number> = new Map([
  ['t', 0x09],
  ['n', 0x0a],
  ['v', 0x0b],
  ['f', 0x0c],
  ['r', 0x0d],
]);

const CLASS_ESCAPES: ReadonlyMap<string, readonly CharRange[]> = new Map([
  ['d', DIGITS],
  ['D', complement(DIGITS)],
  ['w', WORD],
  ['W', complement(WORD)],
  ['s', SPACE],
  ['S', complement(SPACE)],
]);

/** True when the node can match without consuming anything. */
export function isNullable(node: RegexNode): boolean {
  switch (node.type) {
    case 'chars':
      return false;
    case 'assertion':
      return true;
    case 'sequence':
      return node.items.every(isNullable);
    case 'choice':
      return node.items.some(isNullable);
    case 'group':
      return isNullable(node.body);
    default:
      return node.min === 0 || isNullable(node.body);
  }
}

function single(unit: number): readonly CharRange[] {
  return [[unit, unit]];
}

/** The only unit of the ranges, or null for a class such as `\d`. */
function unitOf(ranges: readonly CharRange[]): number | null {
  const [range] = ranges;
  return range && ranges.length === 1 && range[0] === range[1] ? range[0] : null;
}

/**
 * Parses a subset of the ECMAScript syntax (without the `u` flag). The caller has checked that the
 * pattern is valid, so only the subset is enforced here: no lookaround, backreferences and named
 * groups, which have no linear-time implementation or no use in rules.
 */
class Parser {
  #position = 0;
  #groupCount = 0;
  readonly #source: string;

  constructor(source: string) {
    this.#source = source;
  }

  parse(): ParsedRegex {
    const root = this.#choice();
    if (this.#position < this.#source.length) {
      throw new UnsupportedRegexError('unbalanced parenthesis');
    }
    return { root, groupCount: this.#groupCount };
  }

  get #rest(): string {
    return this.#source.slice(this.#position);
  }

  #peek(): string {
    return this.#source.charAt(this.#position);
  }

  #next(): string {
    return this.#source.charAt(this.#position++);
  }

  #accept(text: string): boolean {
    const found = this.#source.startsWith(text, this.#position);
    if (found) {
      this.#position += text.length;
    }
    return found;
  }

  #choice(): RegexNode {
    const first = this.#sequence();
    const items = [first];
    while (this.#accept('|')) {
      items.push(this.#sequence());
    }
    return items.length === 1 ? first : { type: 'choice', items };
  }

  #sequence(): RegexNode {
    const items: RegexNode[] = [];
    while (this.#position < this.#source.length && this.#peek() !== '|' && this.#peek() !== ')') {
      items.push(this.#quantified());
    }
    return { type: 'sequence', items };
  }

  #quantified(): RegexNode {
    const body = this.#atom();
    const bounds = this.#quantifier();
    if (!bounds) {
      return body;
    }
    const greedy = !this.#accept('?');
    // ECMAScript cuts off empty iterations, which depends on the path taken.
    if (bounds.min < bounds.max && isNullable(body)) {
      throw new UnsupportedRegexError('repetition of a possibly empty expression');
    }
    return { type: 'repeat', body, greedy, ...bounds };
  }

  #quantifier(): { min: number; max: number } | null {
    if (this.#accept('*')) {
      return { min: 0, max: Infinity };
    }
    if (this.#accept('+')) {
      return { min: 1, max: Infinity };
    }
    if (this.#accept('?')) {
      return { min: 0, max: 1 };
    }
    const counted = COUNTED.exec(this.#rest);
    if (!counted) {
      return null;
    }
    const [text, from, comma, to] = counted;
    this.#position += text.length;
    const min = Number(from);
    const open = comma ? Infinity : min;
    return { min, max: to ? Number(to) : open };
  }

  #atom(): RegexNode {
    const char = this.#next();
    switch (char) {
      case '(':
        return this.#group();
      case '[':
        return this.#class();
      case '.':
        return { type: 'chars', ranges: LINE_TERMINATORS, negated: true };
      case '^':
        return { type: 'assertion', kind: 'start' };
      case '$':
        return { type: 'assertion', kind: 'end' };
      case '\\':
        if (this.#accept('b')) {
          return { type: 'assertion', kind: 'boundary' };
        }
        if (this.#accept('B')) {
          return { type: 'assertion', kind: 'not-boundary' };
        }
        return { type: 'chars', ranges: this.#escape(), negated: false };
      default:
        return { type: 'chars', ranges: single(char.charCodeAt(0)), negated: false };
    }
  }

  #group(): RegexNode {
    let index: number | null = null;
    if (this.#peek() !== '?') {
      index = ++this.#groupCount;
    } else if (!this.#accept('?:')) {
      throw new UnsupportedRegexError('lookaround, named group or modifier');
    }
    const body = this.#choice();
    if (!this.#accept(')')) {
      throw new UnsupportedRegexError('unbalanced parenthesis');
    }
    return { type: 'group', index, body };
  }

  #class(): RegexNode {
    const negated = this.#accept('^');
    const ranges: CharRange[] = [];
    while (!this.#accept(']')) {
      if (this.#position >= this.#source.length) {
        throw new UnsupportedRegexError('unterminated class');
      }
      const from = this.#classAtom();
      if (this.#peek() !== '-' || this.#rest.startsWith('-]')) {
        ranges.push(...from);
        continue;
      }
      this.#position++;
      const to = this.#classAtom();
      const low = unitOf(from);
      const high = unitOf(to);
      if (low === null || high === null) {
        // `[\w-.]`: the hyphen is literal next to a class.
        ranges.push(...from, ...single(0x2d), ...to);
      } else {
        ranges.push([low, high]);
      }
    }
    return { type: 'chars', ranges, negated };
  }

  #classAtom(): readonly CharRange[] {
    const char = this.#next();
    if (char !== '\\') {
      return single(char.charCodeAt(0));
    }
    return this.#accept('b') ? single(0x08) : this.#escape();
  }

  /** The part after the backslash. */
  #escape(): readonly CharRange[] {
    const char = this.#next();
    const set = CLASS_ESCAPES.get(char);
    if (set) {
      return set;
    }
    const control = CONTROL_ESCAPES.get(char);
    if (control !== undefined) {
      return single(control);
    }
    if (char === 'x' || char === 'u') {
      const digits = this.#rest.slice(0, char === 'x' ? 2 : 4);
      if (!(char === 'x' ? /^[\da-f]{2}$/i : /^[\da-f]{4}$/i).test(digits)) {
        throw new UnsupportedRegexError('escape');
      }
      this.#position += digits.length;
      return single(Number.parseInt(digits, 16));
    }
    // Letters and digits are backreferences, octal codes or reserved.
    if (char === '' || /[A-Za-z0-9]/.test(char)) {
      throw new UnsupportedRegexError('escape');
    }
    return single(char.charCodeAt(0));
  }
}

/** Throws `UnsupportedRegexError`. */
export function parseRegex(source: string): ParsedRegex {
  return new Parser(source).parse();
}
