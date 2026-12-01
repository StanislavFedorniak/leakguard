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
reports `exhausted`.

**Budget of a scan.** For `F = 5000` files that alone would allow `F·B = 10¹¹` steps, and one
installation could occupy the worker all others share. The files and diffs of a scan therefore also
share `S = 2·10⁹` steps. With `t(j)` steps taken by input `j`, input `i` may take

```
b(i) = min(B, max(0, S − Σ t(j), j < i)),      so Σ t(i) ≤ S + ε
```

where `ε` is what single instructions take beyond the end. Secret files come first (see
[scanning.md](scanning.md)), so they get the budget. Built-in rules do not need it and always see
everything. `files_truncated` of a scan counts the files and diffs the custom rules did not finish, and
what they had found there before is kept.

| Custom rules                              | 346 files, 1 MB |
| ----------------------------------------- | --------------- |
| none                                      | 0.06 s          |
| 20, typical (`acme_([A-Za-z0-9]{24,40})`) | 0.70 s          |
| the same with keywords                    | 0.07 s          |
| 20, broad (`[A-Za-z0-9]{32,64}`)          | 4.1 s           |
| the worst file of 1 MB                    | 0.5 s, stopped  |

300 files of 270 kB and 20 rules of the worst kind:

| Limits              | Time   |
| ------------------- | ------ |
| no custom rules     | 1.5 s  |
| per file            | 64.7 s |
| per file and a scan | 22.7 s |

Without the limit of a scan the time grows with the number of files, with it the custom rules take the
same 21 seconds for any number. Measured on one development machine, so only the ratios matter.

## Ignore patterns

Globs become regular expressions too, and a scanned repository brings its own in `.gitignore`.
Backtracking over `k` wildcards takes up to the order of `n^k` steps. Patterns with at most two wildcards
use `RegExp`, others the linear engine. A pattern with more than 16 never matches. At most 5000
lines of a `.gitignore` are read.

## Settings

Rules belong to an installation. Members read them, owners change them.

| Request (`/api/v1/installations/:installationId`)          | For    | Effect                             |
| ---------------------------------------------------------- | ------ | ---------------------------------- |
| `GET /rules`                                               | member | Everything below                   |
| `PUT /rules/builtin/:ruleId`                               | owner  | Switches a built-in rule on or off |
| `POST /custom-rules`, `PUT` and `DELETE /custom-rules/:id` | owner  | At most 20                         |
| `POST /ignore-paths`, `DELETE /ignore-paths/:id`           | owner  | At most 100                        |
| `POST /rescans`                                            | owner  | Scans outdated repositories again  |

Only deviations of built-in rules are stored. Ignored paths apply in the order they were added, those
of a repository after those of the installation.

## Results of different rules

A result is comparable only with one of the same rules. Let `h` be the SHA-256 of

```
ENGINE_VERSION, disabled rules, enabled custom rules, ignore patterns of the repository
```

in a canonical form: the order matters only for ignore patterns, and names are left out. It is computed
from the very data the scan uses and stored with it.

The detections in a file are a function `d_h(path, blob)`. The scan of a push relies on the stored
`D_h(T₀)`, so it reads only `Δ = T₁ \ T₀` if the last completed scan has the same `h`; otherwise
`Δ = T₁`, and the argument in [scanning.md](scanning.md) starts anew. In the same way a commit counts as
read only if a scan with the same `h` has read it.

```mermaid
flowchart TD
    A([Scan of a push]) --> B[Load the rules, compute h]
    B --> C{"h = hash of the last<br/>completed scan?"}
    C -- yes --> D["Read T1 \\ T0"]
    C -- no --> E[Read T1]
    D --> F["Read commits that no scan with h has read"]
    E --> F
    F --> G([Save with h])
```

`ENGINE_VERSION` is part of `h`, so an update of the engine makes all results outdated.

A repository is outdated if the hash of its last completed scan differs from the present one. `rescans`
starts a full scan of each, except for those with a queued scan (it will use the present rules), an
active full scan or a manual one within 5 minutes.

Findings of a rule that was switched off, changed or deleted stay open: a scan that did not look there
proves nothing. An owner closes them.

## Threats

| Threat                                         | Defence                                                                  | Automated test                        |
| ---------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------- |
| ReDoS                                          | Linear engine, limit of the program size                                 | attack patterns, steps counted        |
| Worker occupied by one installation            | Budgets per file and scan, limits of rules, cooldown of rescans          | spent budgets, simultaneous requests  |
| Scan limits used to hide a secret              | Built-in rules have no budget; unfinished files do not close occurrences | spent budget, removed secret          |
| Secret pasted into a rule                      | Name, keywords, ignored path and literals of the pattern are scanned     | each field, search in tables and logs |
| Foreign installation or rule                   | 404; queries contain the installation                                    | stranger, suspended, deleted          |
| Member changes rules                           | `InstallationOwnerGuard`                                                 | every request                         |
| Ignored path tells about a hidden repository   | Only those of visible repositories                                       | hidden repository                     |
| Ignored path for a repository of somebody else | It must be visible and belong to the installation                        | foreign, unknown, other installation  |
| Two requests exceed a limit                    | Advisory lock of the installation                                        | simultaneous requests                 |

The literals of a pattern are what is left when classes, groups, alternatives and counts are replaced by
line breaks, so `api_key = "([a-z0-9]{32})"` is accepted and a pasted token is not.

## Limitations

- Commits beyond the latest 100 are not read again with new rules.
- Another installation of the app starts with the default rules: those of the old one stay with it.
- A password that is a plain word, or one written with escapes such as `\x41`, is not recognized in a
  pattern.
- Simultaneous changes of one rule: the last one wins.
