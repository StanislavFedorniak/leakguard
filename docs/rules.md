# Rules

## Custom patterns

A custom rule is a regular expression of a user that runs in the worker all installations share. A
backtracking engine, such as the one behind `RegExp`, may need exponential time: `(a|a)*b` on 40
letters `a` takes about 2⁴⁰ steps. Static checks for such patterns are easy to get around, so custom rules run
on an engine of our own in `packages/detector/src/regex/`, which is linear for every pattern.
Built-in rules are reviewed and stay on `RegExp`.

```mermaid
flowchart LR
    S[pattern] --> V{valid for RegExp?}
    V -- no --> E1[invalid-syntax]
    V -- yes --> P[parser: syntax tree]
    P -- outside of the subset --> E2[unsupported-syntax]
    P --> Z{size ≤ 500?}
    Z -- no --> E3[pattern-too-complex]
    Z -- yes --> C[Thompson construction: program]
    C -- can match nothing --> E4[matches-empty-string]
    C --> M[Pike VM]
```

**Syntax.** The syntax of `RegExp` without the `u` flag, except lookaround, backreferences, named
groups and repetition of an expression that can be empty, such as `(a*)*`. If the pattern has
groups, the first one is the secret.

**Construction.** Counted repetition is expanded, every other construct adds a constant number of
instructions. The size is computed before anything is expanded, so `(((a{99}){99}){99}){99}` is refused
at once.

**Search.** The VM keeps a list of threads, at most one per instruction, and moves all of them over
one character at a time. With `m` instructions and `n` characters:

- at each of the `n + 1` positions an instruction is visited at most once while the list is built and
  at most once when the list is read, so a search takes at most `(2m + 1)(n + 1)` steps;
- a thread holds a constant amount of data: its instruction, the start and the bounds of the first
  group.

**The same match as `RegExp`.** Threads are added in the order in which backtracking would try the
paths. If two threads reach the same instruction at the same position, what follows is the same for
both, so the later one could only win if the earlier one failed, and then it fails too. Dropping it
changes nothing. When a thread finishes, the threads after it are dropped as well. A test compares more
than 20 000 random pairs of pattern and text with `RegExp`.

**Budget.** All matches of a text may take `O(m·n²)` together, because a search may look far beyond the
end of the match it returns. The custom rules of a file therefore share `B = 20 000 000` steps. Steps are
counted, not timed, so the result does not depend on the load. When the budget is spent, the scan
reports `exhausted`. For `F` files the custom rules take at most `F·B` steps.

| Custom rules                              | 346 files, 1 MB |
| ----------------------------------------- | --------------- |
| none                                      | 0.06 s          |
| 20, typical (`acme_([A-Za-z0-9]{24,40})`) | 0.70 s          |
| the same with keywords                    | 0.07 s          |
| 20, broad (`[A-Za-z0-9]{32,64}`)          | 4.1 s           |
| the worst file of 1 MB                    | 0.5 s, stopped  |

Measured on one development machine, so only the ratios matter.

## Ignore patterns

Globs become regular expressions too, and a scanned repository brings its own in `.gitignore`.
Backtracking over `k` wildcards takes up to the order of `n^k` steps. Patterns with at most two wildcards
use `RegExp`, others the linear engine. A pattern with more than 16 never matches. At most 5000
lines of a `.gitignore` are read.
