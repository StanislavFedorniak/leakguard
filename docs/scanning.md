# Scanning

After the GitHub App is installed, the worker scans every granted repository: the current files of
the default branch and what the latest commits added. After a push to that branch it scans only what
has changed. The detection itself is described in
[detector-calibration.md](detector-calibration.md), the tables in [database.md](database.md).

## Sequence

```mermaid
sequenceDiagram
    participant Queue as Redis queues
    participant Worker
    participant GitHub
    participant DB as PostgreSQL

    Queue->>Worker: installation-sync
    Worker->>GitHub: installation and complete list of repositories
    Worker->>DB: one transaction: repositories and a queued scan for each new one
    Worker->>Queue: scan-initial (scan id)
    Queue->>Worker: scan-initial
    Worker->>DB: scan is running
    Worker->>GitHub: token for this repository only, commits, tree
    loop batches of files, sensitive first
        Worker->>GitHub: GraphQL: up to 50 blobs
        Worker->>Worker: detect, fingerprint, forget the content
    end
    loop commits not scanned before
        Worker->>GitHub: diff of the commit
        Worker->>Worker: detect on the added lines
    end
    Worker->>DB: one transaction: findings, occurrences, statuses, notifications, scan is completed
```

Nothing but the status is written before the last transaction, so a crash leaves no trace and an
attempt can simply be repeated. The stored scan is also an outbox: every minute the worker queues
again whatever is unfinished, and jobs are deduplicated by the scan id.

## Algorithm

```mermaid
flowchart TD
    A([Scan]) --> B{Repository accessible?}
    B -- no --> F([failed: repository_unavailable])
    B -- yes --> C[List commits, the first one is the head]
    C --> D{Empty?}
    D -- yes --> S
    D -- no --> E[Read the tree, select files by priority]
    E --> G[Read blobs in batches]
    G --> H[Scan each path, add detections to the aggregator]
    H --> I[For each commit: known or merge?]
    I -- yes --> N
    I -- no --> J[Read the diff]
    J --> K{Added lines = additions?}
    K -- yes --> L[Scan added lines]
    K -- no --> M[Scan the whole file]
    L --> N{More commits?}
    M --> N
    N -- yes --> I
    N -- no --> O[Check committed files and .gitignore]
    O --> S[Save in one transaction]
    S --> P([completed])
```

### Scan of a push

Let `T₀` be the tree of the commit the last completed scan has read and `T₁` the tree of the present
head, both as sets of pairs (path, blob). The files to read are

```
Δ = T₁ \ T₀
```

What was found in the rest is already stored; a path that is missing in `T₁` was deleted. A renamed
file is in `Δ`, because the path affects the result. Complexity: `O(|T₀| + |T₁|)` in memory and
`2 + |Δ| / 50` requests or so, plus one for each new commit.

**The result on the branch is the same as that of a full scan**, as long as the rules stay the same
(the scan checks this, see [rules.md](rules.md)) and no limit is hit. The detections in a file are a function `d(path, blob)` only. Let the database
hold `D(T₀) = ⋃ d(x), x ∈ T₀` (true after a full scan). The scan adds `d(x)` for `x ∈ Δ` and removes
what was found at the paths that were deleted or read again, so what stays is `d(x)` for
`x ∈ T₀ ∩ T₁`. Together that is `D((T₀ ∩ T₁) ∪ (T₁ \ T₀)) = D(T₁)`. By induction it holds after any
number of pushes. The checks of configuration files always use the whole `T₁`. A test compares both
kinds of scans after each of 25 random edits.

The trees are compared instead of using `GET /compare`, which lists at most 300 files and, after a
force push, compares with the common ancestor instead of the old head, so it misses deleted files.
The webhook only says that there was a push. What it says about commits is not used, so it does not
matter if it is lost, late or repeated.

Everything is read as in a full scan when there is no completed scan yet, when it has used other
rules, when GitHub no longer has the old commit, or when its tree is not complete.

```mermaid
flowchart TD
    A([push]) --> B{Default branch?}
    B -- no --> X([skipped])
    B -- yes --> C{Is a scan queued?}
    C -- yes --> Y([it will read this push too])
    C -- no --> D[Store a queued scan, wait 5 s]
    D --> E{Is another scan running?}
    E -- yes --> W[Try again in 3 s] --> E
    E -- no --> F[Become the running one, read T1 and T0]
    F --> G{T0 available, complete and of the same rules?}
    G -- yes --> H["Δ = T1 \ T0"]
    G -- no --> I["Δ = T1"]
    H --> J[Scan Δ and the commits not scanned before]
    I --> J
    J --> K([Save in one transaction])
```

Measured on a real repository (130 files, 75 commits):

| State          | Files read | Commits read | Time  | Same result as a full scan |
| -------------- | ---------- | ------------ | ----- | -------------------------- |
| Full scan      | 128        | 75           | 8.9 s |                            |
| 1 commit ago   | 0          | 1            | 1.8 s | yes                        |
| 10 commits ago | 31         | 10           | 2.7 s | yes                        |
| 40 commits ago | 74         | 40           | 5.2 s | yes                        |

### One scan at a time

A slow scan of an old state must not overwrite the result of a newer one. The index `uq_scan_running`
allows one running scan per repository; another one waits in the queue without using up attempts. The
base `T₀` is read only after a scan has become the running one, because until then another scan may
still be saved. Pushes have a queue of their own, so long full scans of other repositories do not
delay them.

A queued scan reads the head only after it has started, so all pushes before that share it. The delay
of 5 seconds (`SCAN_PUSH_DELAY_MS`) collects them, and gives GitHub time to show the push everywhere.

A push whose webhook was lost is found by the nightly synchronization: `pushed_at` of the repository
is later than the start of its last scan.

### Notifications

A full scan sends one notification if it found anything new. A scan of a push sends one for each new
finding, or a single one if there are more than 10.

### Selection of files

Let `p(f)` be the priority of a file: 0 for secret files (`.env`, keys), 1 for configuration, 2 for
other code, 3 for tests. Files that are ignored, binary or larger than 1 MB are left out. The rest is
ordered by `p`, and a file is taken while

```
n < N_max   and   Σ size + size(f) ≤ B_max,      N_max = 5000, B_max = 100 MB
```

A file that does not fit is skipped and smaller ones may still be taken. Complexity:
`O(n log n)`. In a repository that exceeds the limits the likely places of secrets are covered first.

### Number of requests

GitHub allows 5000 REST requests per hour and installation. One request per file would spend all of
it on a single repository. Blobs are therefore read by GraphQL, which has a limit of its own, in
batches of at most 50 blobs and 2 MB, so `n` files take about `max(n / 50, bytes / 2 MB)` requests.
The same content at several paths is read once and scanned for each path, because the path affects
the result. A batch that GitHub cannot answer is split in halves, down to a REST request for a single
blob. When fewer than 100 requests are left, the scan waits for the reset in the queue, and the rest
of the limit stays available to the synchronization.

### Diffs

The parser keeps the new side of a patch: unchanged lines are context, added lines are what the
commit is responsible for. A detection counts if it touches an added line. Positions are translated
back to the file through a table of line numbers. A match that spans two hunks is dropped, because
the lines between them are unknown. GitHub omits or cuts large patches without saying so; the number
of added lines shows it, and then the whole file is scanned.

### Deduplication and life cycle

`fingerprint = HMAC-SHA256(secret, FINGERPRINT_PEPPER)`; for configuration problems the input is
`config:<ruleId>:<path>`. Let `H` be the findings with an occurrence on the branch before the scan and
`H'` after it.

| Event                            | Effect                             |
| -------------------------------- | ---------------------------------- |
| New fingerprint                  | A finding is created as `open`     |
| Known fingerprint                | New occurrences, the status stays  |
| `resolved` and `f ∉ H`, `f ∈ H'` | Reopened by the system             |
| `resolved` and `f ∈ H`           | Stays: moving a line is not a leak |
| `false_positive`, `ignored`      | Never reopened                     |
| `.gitignore` gap fixed           | Resolved by the system             |
| Secret removed from the branch   | Stays open: the history exposes it |

An occurrence on the branch that was not seen again is removed only if the scan really looked there:
the file is gone from a complete tree, or it was scanned completely with the same rule switched on.
Files left out by a limit and ignored paths keep their occurrences.

The severity of a finding is that of its strongest occurrence and is recalculated after every scan.

## Failures

| Failure                               | Reaction                                             |
| ------------------------------------- | ---------------------------------------------------- |
| Rate limit                            | Back to `queued` until the reset, no attempt is used |
| GitHub or database error              | Five attempts with exponential delay, then `failed`  |
| Repository removed, App suspended     | `failed` at once, nothing is stored                  |
| Worker dies                           | Another one starts the scan again                    |
| Scan that kills its worker repeatedly | `failed`                                             |
| Redis not available                   | The scan waits in PostgreSQL                         |
| Another scan is running               | Tried again in 3 seconds, no attempt is used         |
| Two workers run one scan              | An advisory lock; the second result is discarded     |
| Initial scan failed                   | Repeated by a synchronization after 12 hours         |

## Security

- The token of a scan is limited to one repository by its id and to `contents: read`. The name is
  read with the same token, so a renamed or recreated repository cannot change the target.
- A raw secret lives only while its file is scanned. The aggregator keeps its fingerprint and a masked
  preview. Queue jobs hold only the scan id.
- Errors are stored as codes, and failed jobs keep no original message: it might quote file contents.
- A test generates secrets, runs a scan and searches every table, the queue and the log for them.

## Limitations

- Only the default branch is scanned. A secret on another branch is found when it is merged; after a
  squash merge the intermediate commits of that branch are never read.
- A push does not read unchanged files, so files a limit has left out need a full scan. New rules
  apply to the whole repository from the next scan on. An owner can start one.
- Merge commits are not read: their diff repeats the merged commits. A secret added while resolving
  a conflict is found only if it is still on the branch.
- UTF-16 files count as binary. Of one commit at most 3000 files are read (a limit of GitHub).
- With an incomplete diff, all secrets in the file are attributed to the commit.
- Another pepper makes all findings look new.
- Commits beyond the limit (100) are not read.
