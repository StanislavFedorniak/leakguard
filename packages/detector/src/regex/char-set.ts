/** UTF-16 code units, inclusive. */
export type CharRange = readonly [from: number, to: number];

const MAX_UNIT = 0xffff;
const ASCII_SIZE = 128;

export const DIGITS: readonly CharRange[] = [[0x30, 0x39]];
export const WORD: readonly CharRange[] = [
  [0x30, 0x39],
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
];
export const SPACE: readonly CharRange[] = [
  [0x09, 0x0d],
  [0x20, 0x20],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
  [0xfeff, 0xfeff],
];
export const LINE_TERMINATORS: readonly CharRange[] = [
  [0x0a, 0x0a],
  [0x0d, 0x0d],
  [0x2028, 0x2029],
];

/** Everything outside of sorted, disjoint ranges. */
export function complement(ranges: readonly CharRange[]): CharRange[] {
  const result: CharRange[] = [];
  let next = 0;
  for (const [from, to] of ranges) {
    if (from > next) {
      result.push([next, from - 1]);
    }
    next = to + 1;
  }
  if (next <= MAX_UNIT) {
    result.push([next, MAX_UNIT]);
  }
  return result;
}

/** `Canonicalize` of the ECMAScript specification for patterns without the `u` flag. */
function canonicalize(unit: number): number {
  const upper = String.fromCharCode(unit).toUpperCase();
  const code = upper.charCodeAt(0);
  return upper.length !== 1 || (unit >= ASCII_SIZE && code < ASCII_SIZE) ? unit : code;
}

let caseVariants: ReadonlyMap<number, readonly number[]> | undefined;

/** Units that are equal when the case is ignored, including the unit itself. */
function variantsOf(unit: number): readonly number[] {
  if (!caseVariants) {
    const byCanonical = new Map<number, number[]>();
    for (let code = 0; code <= MAX_UNIT; code++) {
      const canonical = canonicalize(code);
      const group = byCanonical.get(canonical);
      if (group) {
        group.push(code);
      } else {
        byCanonical.set(canonical, [code]);
      }
    }
    caseVariants = byCanonical;
  }
  return caseVariants.get(canonicalize(unit)) ?? [unit];
}

/** A set of UTF-16 code units. ASCII, which is almost all input, is a table lookup. */
export class CharSet {
  readonly #ranges: readonly CharRange[];
  readonly #negated: boolean;
  readonly #ignoreCase: boolean;
  readonly #ascii = new Uint8Array(ASCII_SIZE);

  constructor(ranges: readonly CharRange[], negated: boolean, ignoreCase: boolean) {
    this.#ranges = ranges;
    this.#negated = negated;
    this.#ignoreCase = ignoreCase;
    for (let unit = 0; unit < ASCII_SIZE; unit++) {
      this.#ascii[unit] = this.#test(unit) ? 1 : 0;
    }
  }

  has(unit: number): boolean {
    return unit < ASCII_SIZE ? this.#ascii[unit] === 1 : this.#test(unit);
  }

  /** The specification ignores the case first and negates afterwards. */
  #test(unit: number): boolean {
    const found = this.#ignoreCase
      ? variantsOf(unit).some((variant) => this.#contains(variant))
      : this.#contains(unit);
    return found !== this.#negated;
  }

  #contains(unit: number): boolean {
    return this.#ranges.some(([from, to]) => unit >= from && unit <= to);
  }
}
