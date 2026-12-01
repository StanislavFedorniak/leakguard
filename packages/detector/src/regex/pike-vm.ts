import { CharSet, WORD } from './char-set.js';
import type { Program } from './compiler.js';
import type { AssertionKind } from './parser.js';

/** Steps left. Counted and not timed, so the result does not depend on the load of the machine. */
export interface StepBudget {
  remaining: number;
}

export interface VmMatch {
  readonly start: number;
  readonly end: number;
  /** Bounds of the first capture group, or null when it did not take part in the match. */
  readonly group: readonly [start: number, end: number] | null;
}

const NONE = -1;
const ASCII_SIZE = 128;
const WORD_SET = new CharSet(WORD, false, false);

/** Threads in the order of priority, at most one per instruction. */
class ThreadList {
  size = 0;
  generation = 0;
  readonly pcs: Int32Array;
  readonly starts: Int32Array;
  readonly groupStarts: Int32Array;
  readonly groupEnds: Int32Array;
  /** Generation in which an instruction was visited last. */
  readonly visited: Float64Array;

  constructor(capacity: number) {
    this.pcs = new Int32Array(capacity);
    this.starts = new Int32Array(capacity);
    this.groupStarts = new Int32Array(capacity);
    this.groupEnds = new Int32Array(capacity);
    this.visited = new Float64Array(capacity);
  }

  clear(): void {
    this.size = 0;
    this.generation++;
  }
}

function isWordAt(text: string, position: number): boolean {
  return position >= 0 && position < text.length && WORD_SET.has(text.charCodeAt(position));
}

function holds(kind: AssertionKind, text: string, position: number): boolean {
  switch (kind) {
    case 'start':
      return position === 0;
    case 'end':
      return position === text.length;
    case 'boundary':
      return isWordAt(text, position - 1) !== isWordAt(text, position);
    default:
      return isWordAt(text, position - 1) === isWordAt(text, position);
  }
}

/** Sets of the characters a match may start with. */
function firstSets(program: Program): CharSet[] {
  const sets: CharSet[] = [];
  const seen = new Set<number>();
  const pending = [0];
  for (let pc = pending.pop(); pc !== undefined; pc = pending.pop()) {
    const instruction = program[pc];
    if (!instruction || seen.has(pc)) {
      continue;
    }
    seen.add(pc);
    switch (instruction.op) {
      case 'char':
        sets.push(instruction.set);
        break;
      case 'split':
        pending.push(instruction.first, instruction.second);
        break;
      case 'jump':
        pending.push(instruction.target);
        break;
      default:
        pending.push(pc + 1);
    }
  }
  return sets;
}

/**
 * Simulates all paths through the program at once (Thompson, Pike). An instruction is visited at
 * most once per position, so a search takes O(m·n). Visiting in the order of priority keeps exactly
 * the path a backtracking matcher would take first: a later thread at the same instruction has the
 * same future and a lower priority.
 */
export class PikeVm {
  readonly #program: Program;
  readonly #isAnchored: boolean;
  /** Characters a match may start with, or null when it may be empty. */
  readonly #first: readonly CharSet[] | null;
  readonly #firstAscii: Uint8Array;
  #current: ThreadList;
  #next: ThreadList;

  constructor(program: Program, isNullable: boolean) {
    this.#program = program;
    const [entry] = program;
    this.#isAnchored = entry?.op === 'assertion' && entry.kind === 'start';
    const first = firstSets(program);
    this.#first = isNullable ? null : first;
    this.#firstAscii = Uint8Array.from({ length: ASCII_SIZE }, (_, unit) =>
      first.some((set) => set.has(unit)) ? 1 : 0,
    );
    this.#current = new ThreadList(program.length);
    this.#next = new ThreadList(program.length);
  }

  /** The leftmost match at or after `from`. Null also when the budget is spent. */
  find(text: string, from: number, budget: StepBudget): VmMatch | null {
    this.#current.clear();
    let best: VmMatch | null = null;
    for (let position = from; position <= text.length; position++) {
      if (!best && this.#maySeed(text, position)) {
        this.#add(this.#current, 0, text, position, position, NONE, NONE, budget);
      }
      const isIdle = this.#current.size === 0;
      if (isIdle && (best || this.#isAnchored)) {
        break;
      }
      budget.remaining--;
      if (isIdle) {
        // Forgets the visits of a search that failed here: the next position is another one.
        this.#current.clear();
      } else {
        best = this.#step(text, position, budget) ?? best;
        [this.#current, this.#next] = [this.#next, this.#current];
      }
      if (budget.remaining < 0) {
        return null;
      }
    }
    return best;
  }

  #maySeed(text: string, position: number): boolean {
    if (this.#isAnchored && position > 0) {
      return false;
    }
    if (!this.#first) {
      return true;
    }
    if (position >= text.length) {
      return false;
    }
    const unit = text.charCodeAt(position);
    return unit < ASCII_SIZE
      ? this.#firstAscii[unit] === 1
      : this.#first.some((set) => set.has(unit));
  }

  /** Moves the threads over one character. Returns the match of the strongest finished thread. */
  #step(text: string, position: number, budget: StepBudget): VmMatch | null {
    const current = this.#current;
    const next = this.#next;
    next.clear();
    const unit = position < text.length ? text.charCodeAt(position) : NONE;
    for (let i = 0; i < current.size; i++) {
      budget.remaining--;
      const pc = current.pcs[i] ?? 0;
      const start = current.starts[i] ?? 0;
      const groupStart = current.groupStarts[i] ?? NONE;
      const groupEnd = current.groupEnds[i] ?? NONE;
      const instruction = this.#program[pc];
      if (instruction?.op === 'match') {
        // The threads that follow have a lower priority.
        return { start, end: position, group: groupEnd === NONE ? null : [groupStart, groupEnd] };
      }
      if (instruction?.op === 'char' && unit !== NONE && instruction.set.has(unit)) {
        this.#add(next, pc + 1, text, position + 1, start, groupStart, groupEnd, budget);
      }
    }
    return null;
  }

  /** Follows everything that consumes no characters. The depth is limited by the program size. */
  #add(
    list: ThreadList,
    pc: number,
    text: string,
    position: number,
    start: number,
    groupStart: number,
    groupEnd: number,
    budget: StepBudget,
  ): void {
    if (list.visited[pc] === list.generation) {
      return;
    }
    list.visited[pc] = list.generation;
    budget.remaining--;
    const instruction = this.#program[pc];
    switch (instruction?.op) {
      case 'split':
        this.#add(list, instruction.first, text, position, start, groupStart, groupEnd, budget);
        this.#add(list, instruction.second, text, position, start, groupStart, groupEnd, budget);
        break;
      case 'jump':
        this.#add(list, instruction.target, text, position, start, groupStart, groupEnd, budget);
        break;
      case 'assertion':
        if (holds(instruction.kind, text, position)) {
          this.#add(list, pc + 1, text, position, start, groupStart, groupEnd, budget);
        }
        break;
      case 'group-start':
        this.#add(list, pc + 1, text, position, start, position, NONE, budget);
        break;
      case 'group-end':
        this.#add(list, pc + 1, text, position, start, groupStart, position, budget);
        break;
      case 'group-reset':
        this.#add(list, pc + 1, text, position, start, NONE, NONE, budget);
        break;
      case 'char':
      case 'match':
        list.pcs[list.size] = pc;
        list.starts[list.size] = start;
        list.groupStarts[list.size] = groupStart;
        list.groupEnds[list.size] = groupEnd;
        list.size++;
        break;
    }
  }
}
