import { CharSet } from './char-set.js';
import type { AssertionKind, RegexNode, RepeatNode } from './parser.js';

export type Instruction =
  | { readonly op: 'char'; readonly set: CharSet }
  | { readonly op: 'assertion'; readonly kind: AssertionKind }
  /** `first` has priority over `second`. */
  | { readonly op: 'split'; first: number; second: number }
  | { readonly op: 'jump'; target: number }
  /** Bounds of the first capture group, the only one rules use. */
  | { readonly op: 'group-start' }
  | { readonly op: 'group-end' }
  /** ECMAScript forgets the captures of a loop body at every iteration. */
  | { readonly op: 'group-reset' }
  | { readonly op: 'match' };

export type Program = readonly Instruction[];

/** The expanded pattern is larger than the limit. */
export class RegexTooLargeError extends Error {
  constructor(size: number, limit: number) {
    super(`Pattern needs ${size} instructions, the limit is ${limit}`);
    this.name = 'RegexTooLargeError';
  }
}

function hasFirstGroup(node: RegexNode): boolean {
  switch (node.type) {
    case 'chars':
    case 'assertion':
      return false;
    case 'sequence':
    case 'choice':
      return node.items.some(hasFirstGroup);
    case 'group':
      return node.index === 1 || hasFirstGroup(node.body);
    default:
      return hasFirstGroup(node.body);
  }
}

/** Needed only where the body may run again. */
function resetsGroup({ max, body }: RepeatNode): boolean {
  return max > 1 && hasFirstGroup(body);
}

/** Number of instructions of a node, computed before anything is expanded. */
export function programSize(node: RegexNode): number {
  switch (node.type) {
    case 'chars':
    case 'assertion':
      return 1;
    case 'sequence':
      return node.items.reduce((sum, item) => sum + programSize(item), 0);
    case 'choice':
      return node.items.reduce((sum, item) => sum + programSize(item) + 2, -2);
    case 'group':
      return programSize(node.body) + (node.index === 1 ? 2 : 0);
    default: {
      const { min, max } = node;
      const body = programSize(node.body) + (resetsGroup(node) ? 1 : 0);
      // Copies of an empty body emit nothing but still take time.
      const required = min * Math.max(body, 1);
      return required + (max === Infinity ? body + 2 : (max - min) * (body + 1));
    }
  }
}

class Compiler {
  readonly program: Instruction[] = [];
  readonly #ignoreCase: boolean;

  constructor(ignoreCase: boolean) {
    this.#ignoreCase = ignoreCase;
  }

  emit<T extends Instruction>(instruction: T): T {
    this.program.push(instruction);
    return instruction;
  }

  emitNode(node: RegexNode): void {
    switch (node.type) {
      case 'chars':
        this.emit({ op: 'char', set: new CharSet(node.ranges, node.negated, this.#ignoreCase) });
        break;
      case 'assertion':
        this.emit({ op: 'assertion', kind: node.kind });
        break;
      case 'sequence':
        for (const item of node.items) {
          this.emitNode(item);
        }
        break;
      case 'choice':
        this.#emitChoice(node.items);
        break;
      case 'group':
        if (node.index === 1) {
          this.emit({ op: 'group-start' });
        }
        this.emitNode(node.body);
        if (node.index === 1) {
          this.emit({ op: 'group-end' });
        }
        break;
      case 'repeat':
        this.#emitRepeat(node);
        break;
    }
  }

  /** A fork between the code that follows and an address the returned function sets later. */
  #emitFork(preferNext: boolean): (other: number) => void {
    const next = this.program.length + 1;
    const split = this.emit({ op: 'split', first: next, second: next });
    return (other) => {
      split[preferNext ? 'second' : 'first'] = other;
    };
  }

  #emitChoice(items: readonly RegexNode[]): void {
    const jumps: { target: number }[] = [];
    for (const item of items.slice(0, -1)) {
      const otherwise = this.#emitFork(true);
      this.emitNode(item);
      jumps.push(this.emit({ op: 'jump', target: 0 }));
      otherwise(this.program.length);
    }
    for (const item of items.slice(-1)) {
      this.emitNode(item);
    }
    for (const jump of jumps) {
      jump.target = this.program.length;
    }
  }

  #emitBody(node: RepeatNode): void {
    if (resetsGroup(node)) {
      this.emit({ op: 'group-reset' });
    }
    this.emitNode(node.body);
  }

  #emitRepeat(node: RepeatNode): void {
    const { min, max, greedy } = node;
    for (let i = 0; i < min; i++) {
      this.#emitBody(node);
    }
    if (max === Infinity) {
      const start = this.program.length;
      const leave = this.#emitFork(greedy);
      this.#emitBody(node);
      this.emit({ op: 'jump', target: start });
      leave(this.program.length);
      return;
    }
    const forks: ((other: number) => void)[] = [];
    for (let i = min; i < max; i++) {
      forks.push(this.#emitFork(greedy));
      this.#emitBody(node);
    }
    for (const leave of forks) {
      leave(this.program.length);
    }
  }
}

/** Thompson's construction: the program is linear in the size of the expanded pattern. */
export function compileProgram(root: RegexNode, ignoreCase: boolean, maxSize: number): Program {
  const size = programSize(root) + 1;
  if (size > maxSize) {
    throw new RegexTooLargeError(size, maxSize);
  }
  const compiler = new Compiler(ignoreCase);
  compiler.emitNode(root);
  compiler.emit({ op: 'match' });
  return compiler.program;
}
