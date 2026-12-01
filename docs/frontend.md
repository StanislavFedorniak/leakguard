# Client

React, Vite, Tailwind CSS, TanStack Query and react-i18next (Ukrainian and English). The client holds
no secrets: it gets masked previews only, and the session is an httpOnly cookie.

## Pages

```mermaid
flowchart LR
    Home["/"] --> Login["/login"]
    Login -->|GitHub| Repositories["/repositories"]
    Repositories --> Repository["/repositories/:id"]
    Repositories --> Rules["/installations/:id/rules"]
    Repository --> Rules
    Repository --> Scan["/scans/:id"]
    Repository -->|severity| Findings["/findings"]
    Scan --> Findings
    Findings --> Finding["/findings/:id"]
    Finding --> Findings
    Header([header]) --> Repositories
    Header --> Findings
```

| Page                       | Shows                                                                   | Forms                                                  |
| -------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------ |
| `/`                        | What LeakGuard does, state of the system                                |                                                        |
| `/login`                   | Permissions, reason of a failed sign-in                                 |                                                        |
| `/repositories`            | Accounts with roles, repositories                                       | Search, account                                        |
| `/repositories/:id`        | Risk, open findings by severity, history of scans                       | Start of a scan (owners)                               |
| `/installations/:id/rules` | Rules of an account, repositories scanned with other rules              | Switches, custom rules, ignored paths, rescan (owners) |
| `/scans/:id`               | Status, counters, reason of a failure                                   |                                                        |
| `/findings`                | Findings ordered by risk                                                | Filters, order                                         |
| `/findings/:id`            | Factors of the risk, remediation plan, places, history of the decisions | Change of status with a comment                        |

Filters, order and pages are kept in the URL: a view can be shared, and "back" undoes a filter.
Values that make no sense are dropped, severities are sorted and defaults are left out, so equal
views have one URL and one cached answer.

## Reused components

| Component        | Used in                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| `SeverityBadge`  | `RepositoryStats`, `FindingFilterBar`, `FindingsTable`, `OccurrenceList`, `FindingPage`, `RulePreview` |
| `StatusBadge`    | `ScanHistory`, `ScanPage`, `FindingsTable`, `StatusHistory`, `FindingPage`                             |
| `StatCard`       | `RepositoryStats`, `ScanStats`, `RiskBreakdown`                                                        |
| `DataTable`      | `ScanHistory`, `FindingsTable`, `OccurrenceList`, `CustomRules`, `IgnorePaths`                         |
| `PageNavigation` | `RepositoryList`, `ScanHistory`, `FindingList`, `OccurrenceList`, `StatusHistory`                      |
| `Button`         | `StartScan`, `FindingsPage`, `ChangeStatus`, `OutdatedNotice`, `CustomRules` and 3 more                |
| `TextField`      | `RuleEditor`, `RulePreview`, `AddIgnorePath`                                                           |
| `TextArea`       | `ChangeStatus`, `RulePreview`, `IgnorePreview`                                                         |
| `SelectField`    | `RepositoryFilterBar`, `FindingFilterBar`, `RuleEditor`, `AddIgnorePath`                               |
| `ConfirmButton`  | `CustomRules`, `IgnorePaths`                                                                           |
| `SaveError`      | `BuiltinRules`, `CustomRules`, `RuleEditor`, `IgnorePaths`, `AddIgnorePath`, `OutdatedNotice`          |
| `TextLink`       | `RepositoryList`, `RepositoryPage`, `ScanPage`, `FindingsPage`, `FindingPage` and 4 more               |
| `ExternalLink`   | `RepositoryList`, `RepositoryPage`, `ScanPage`, `OccurrenceList`                                       |
| `EmptyState`     | `RepositoryList`, `ScanHistory`, `FindingList`, `OccurrenceList`, `StatusHistory` and 2 more           |
| `LoadError`      | `RepositoryPage`, `ScanPage`, `FindingPage`, `RulesPage`                                               |

`DataTable` is a table from 640 px on and a list of cards on a phone. Colors of severities, statuses
and priorities have one source, `lib/tones.ts`; the text always carries the meaning too.

## Algorithms

### Remediation plan

`lib/remediation.ts` turns a finding into an ordered list of steps. It is a pure function; the texts
are in the locales.

```mermaid
flowchart TD
    Start([finding]) --> Kind{kind}
    Kind -->|gitignore| Gitignore[complete .gitignore] --> End([plan])
    Kind -->|secret, committed file| Severe{"public repository and<br/>severity high or critical?"}
    Severe -->|yes| Urgent[revoke: immediately]
    Severe -->|no| Required[revoke: required]
    Urgent --> Usage
    Required --> Usage["check the usage:<br/>required if public, else optional"]
    Usage --> Branch{on the branch?}
    Branch -->|no| History[the removal is not enough]
    Branch -->|"yes, secret"| Code[remove from the code, read from the environment]
    Branch -->|"yes, file"| File[untrack the file, complete .gitignore]
    History --> Clean
    Code --> Clean
    File --> Clean[clean the history: optional]
    Clean --> End
```

How to revoke depends on the category of the credential. Tests check these properties for every
combination of the inputs:

- the plan is not empty and repeats no step;
- when something has leaked, revoking comes first: whoever has copied the secret keeps it, whatever
  happens to the repository;
- cleaning of the history comes last and is optional: clones and forks keep the old commits;
- an incomplete `.gitignore` asks for nothing to be revoked.

Commands in the texts contain `<path>`, not the path from the repository: a file name such as
`$(…)` would run in the terminal it is pasted into.

### Polling of scans

An active scan of age `a` is asked about again after

```
τ(a) = min(15 s, max(2 s, a / 5))
```

Until the upper limit applies, the end is noticed at most `max(2 s, 20 % of the age)` late, not
counting the request itself. Polling stops when the scan ends. The status is monotonic, so as soon as
any answer reports the end, the scan has ended; the risk, the history and the findings are then
refreshed.

### Preview of rules

The editor runs the engine of the server, `packages/detector`, on a sample in the browser. The sample is
sent nowhere, and the same functions check a rule before it is sent, so a mistake is explained while it is typed.

```mermaid
flowchart TD
    A([rule, path, sample]) --> B{"pattern compiles?"}
    B -- no --> E[reason next to the field]
    B -- yes --> C["scan with this rule alone,<br/>minimum score 0, at most 2 000 000 steps"]
    C --> D{path never scanned?}
    D -- yes --> X[say so]
    D -- no --> F["for each match: score s"]
    F --> G{"s ≥ 0.4?"}
    G -- yes --> R[will be reported, severity]
    G -- no --> L["too low: why the rule reports nothing"]
    R --> M[cut the text into segments, mark the matches]
    L --> M
```

Matches are ordered and do not overlap, so the text is cut in `O(n + k)` and the segments put together
give the text again. They are rendered as text, never as HTML. The step limit is a tenth of that of a
file, because the preview runs while the user types; the input has priority over it (`useDeferredValue`).

A new ignored path is compared with the present ones. For a path `p`, the patterns `B` of the scope and
the new pattern `n`:

| `p` ignored by `B` | by `B, n` | Outcome               |
| ------------------ | --------- | --------------------- |
| no                 | no        | scanned               |
| no                 | yes       | will be skipped       |
| yes                | yes       | skipped already       |
| yes                | no        | will be scanned again |

Dependencies, build results and lock files are never scanned, whatever the patterns are. The patterns
of a repository come after those of the installation, as in a scan.

### Change of a status

```mermaid
sequenceDiagram
    actor User
    participant Page
    participant API

    User->>Page: decision, comment
    Page->>API: from (what the user saw), to, comment
    alt accepted
        API-->>Page: 201
        Page->>API: findings, risk of the repository
        Page-->>User: new status, empty comment
    else another decision came first
        API-->>Page: 409
        Page->>API: findings, risk of the repository
        Page-->>User: current status, reason, the comment is kept
    else secret in the comment
        API-->>Page: 422
        Page-->>User: reason, the comment is kept
    else access removed
        API-->>Page: 404
        Page->>API: findings
        Page-->>User: not found, the loaded data disappears
    end
```

Nothing is shown before the server accepts it.

## Errors

| Answer   | Reaction                                                       |
| -------- | -------------------------------------------------------------- |
| 400, 404 | "Not found" instead of the page, the same for both             |
| 401      | The session ends in the interface, also after a command        |
| 4xx      | Not repeated; a command explains the reason                    |
| others   | Queries are repeated once, then the page or section reports it |

## Limitations

- An ignored path can be limited to one of the first 100 repositories of an account.
- The theme is light: dark styles exist, but nothing switches them on yet.
