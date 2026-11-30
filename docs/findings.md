# Findings and scans: API

How users read the results of scans, decide about findings and start scans. How findings come into
being is described in [scanning.md](scanning.md), who sees which repository in [access.md](access.md).

## Risk index

Severity says how bad a leak of this credential is. Two findings of one severity are still not
equally urgent: a key on the branch of a public repository is read by anybody, the same key in the
history of a private one only by the team. The list is therefore ordered by

```
R(f) = I(severity) · X(visibility) · E(exposure)
```

| Factor | Values                                      |
| ------ | ------------------------------------------- |
| `I`    | low 0.1, medium 0.3, high 0.6, critical 0.9 |
| `X`    | public 1, private 0.5                       |
| `E`    | on the branch 1, only in the history 0.8    |

Example: a critical finding in the history of a private repository has `0.9 · 0.5 · 0.8 = 0.36`. A
high one on the branch of a public repository has `0.6` and comes first.

**The context may swap neighbouring severities but never skip one.** The weakest context multiplies
by `0.5 · 0.8 = 0.4`, the strongest by 1:

```
critical vs medium:  0.4 · 0.9 = 0.36 > 0.3
high     vs low:     0.4 · 0.6 = 0.24 > 0.1
```

The risk of a repository with the open findings `f₁ … fₙ` is

```
R(repo) = 1 − Π (1 − R(fᵢ))
```

It is 0 without findings, equals `R(f)` for a single one, grows with each finding and stays within
[0, 1]. A sum would not be bounded, a maximum would ignore how many there are, and an average would
fall when a minor finding is added.

Limits of the model: the factors are expert values, not measured ones, and the index is not a
probability. The product treats findings as independent, although several often come from one file.
The score of the detector does not take part: it only decides whether something is a secret.

The index is computed in SQL from the constants of `packages/shared/src/risk.ts` and not stored,
because the visibility of a repository and the state of its branch change without the finding. The
cost of a list is `O(n log n)` for the `n` findings that pass the filters.

## Endpoints

All of them require a session and start with `/api/v1`.

| Method and path                          | Purpose                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------- |
| `GET /repositories/:repositoryId`        | Role of the user, risk, open findings by severity, last full scan             |
| `GET /repositories/:repositoryId/scans`  | Scans, the newest first                                                       |
| `POST /repositories/:repositoryId/scans` | Start a full scan (owners)                                                    |
| `GET /scans/:id`                         | Status and counters                                                           |
| `GET /findings`                          | `repositoryId`, `status`, `severity`, `kind`, `onBranch`, `sort=risk\|newest` |
| `GET /findings/:id`                      | Details and the factors of the risk                                           |
| `GET /findings/:id/occurrences`          | Places, those on the branch first                                             |
| `GET /findings/:id/status-changes`       | History, the newest first                                                     |
| `POST /findings/:id/status-changes`      | Change the status: `from`, `to`, optional `comment`                           |

`status` and `severity` may be repeated. Lists are paginated with `page` and `limit` (at most 100).

| Status | Meaning                                                                       |
| ------ | ----------------------------------------------------------------------------- |
| 400    | Malformed id, filter or body; a transition that is not allowed                |
| 401    | No session                                                                    |
| 403    | Only owners may do this; a request from another site                          |
| 404    | It does not exist or the user does not see it: the answer does not tell which |
| 409    | The status has changed meanwhile; a full scan is already queued or running    |
| 422    | The comment contains a secret                                                 |
| 429    | The last manual scan was started less than 5 minutes ago; see `Retry-After`   |

## Life cycle

```mermaid
stateDiagram-v2
    [*] --> open: found by a scan
    open --> resolved: user, or the system (.gitignore completed)
    open --> false_positive: user
    open --> ignored: user
    resolved --> open: user, or the system (back on the branch)
    false_positive --> open: user
    ignored --> open: user
```

Another reason is given by reopening first, so the history shows why the earlier decision was
withdrawn. Members may change statuses, only owners may start scans.

```mermaid
sequenceDiagram
    actor User
    participant API
    participant DB as PostgreSQL

    User->>API: POST status-changes (from, to, comment)
    API->>API: session, origin, transition allowed?
    API->>API: detector: secret in the comment?
    alt secret
        API-->>User: 422
    end
    rect rgb(235, 245, 240)
        Note over API,DB: one transaction
        API->>DB: SELECT the finding among the visible ones FOR UPDATE
        alt not found
            API-->>User: 404
        else status is not "from"
            API-->>User: 409
        else
            API->>DB: new status
            API->>DB: record of the change
        end
    end
    API-->>User: 201, the change
```

`from` is what the user saw. Of two simultaneous decisions, or of a user and a scan, the second one
finds another status and gets 409 instead of overwriting the first.

## Manual scan

One `INSERT` checks the cooldown and lets the unique index of active scans decide between
simultaneous requests. The scan is then queued; if Redis is not available, it waits in PostgreSQL and
the sweep queues it within about a minute, so the answer is 202 in both cases.

The cooldown exists because all repositories of an installation share one request limit of GitHub.
Only manual scans count, failed ones too.

## Security

| Threat                                   | Defence                                                        | Automated test                                         |
| ---------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------ |
| Reading findings of a foreign repository | Every query is limited by `RepositoryAccessService.visibleTo`  | every endpoint as a stranger                           |
| Access kept after removal or suspension  | The same condition                                             | removed, suspended and uninstalled, every endpoint     |
| Guessing which ids exist                 | 404 for what is hidden, as on GitHub                           | same                                                   |
| A member spends the request limit        | `RepositoryOwnerGuard`                                         | member, owner of another installation                  |
| An owner spends the request limit        | One active full scan, cooldown                                 | simultaneous requests, repeated request                |
| Lost decision                            | Row lock and the expected status                               | simultaneous decisions; fails without the lock         |
| Secret stored through a comment          | The detector checks it; the answer and the log do not quote it | generated token; database, answer and log are searched |
| Guessing a secret by its fingerprint     | The fingerprint is never sent                                  | list and details                                       |
| Cross-site request                       | `SameSite` cookie and the origin check                         | foreign origin                                         |

## Limitations

- A password that is an ordinary word cannot be recognized in a comment. Custom rules are not applied
  to comments.
- Pages are offsets: a finding that appears between two requests shifts the following ones.
- A manual scan does not read again the commits that were scanned before, so a new rule applies to
  the files of the branch and to new commits only.
