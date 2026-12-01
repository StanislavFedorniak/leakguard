# Client

React, Vite, Tailwind CSS, TanStack Query and react-i18next (Ukrainian and English). The client holds
no secrets: it gets masked previews only, and the session is an httpOnly cookie.

## Pages

```mermaid
flowchart LR
    Home["/"] --> Login["/login"]
    Login -->|GitHub| Repositories["/repositories"]
    Repositories --> Repository["/repositories/:id"]
    Repository --> Scan["/scans/:id"]
    Repository -->|severity| Findings["/findings"]
    Scan --> Findings
    Findings --> Finding["/findings/:id"]
    Finding --> Findings
    Header([header]) --> Repositories
    Header --> Findings
```

| Page                | Shows                                                                   | Forms                           |
| ------------------- | ----------------------------------------------------------------------- | ------------------------------- |
| `/`                 | What LeakGuard does, state of the system                                |                                 |
| `/login`            | Permissions, reason of a failed sign-in                                 |                                 |
| `/repositories`     | Accounts with roles, repositories                                       | Search, account                 |
| `/repositories/:id` | Risk, open findings by severity, history of scans                       | Start of a scan (owners)        |
| `/scans/:id`        | Status, counters, reason of a failure                                   |                                 |
| `/findings`         | Findings ordered by risk                                                | Filters, order                  |
| `/findings/:id`     | Factors of the risk, remediation plan, places, history of the decisions | Change of status with a comment |

Filters, order and pages are kept in the URL: a view can be shared, and "back" undoes a filter.
Values that make no sense are dropped, severities are sorted and defaults are left out, so equal
views have one URL and one cached answer.

## Reused components

| Component        | Used in                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `SeverityBadge`  | `RepositoryStats`, `FindingFilterBar`, `FindingsTable`, `OccurrenceList`, `FindingPage`      |
| `StatusBadge`    | `ScanHistory`, `ScanPage`, `FindingsTable`, `StatusHistory`, `FindingPage`                   |
| `StatCard`       | `RepositoryStats`, `ScanStats`, `RiskBreakdown`                                              |
| `DataTable`      | `ScanHistory`, `FindingsTable`, `OccurrenceList`                                             |
| `PageNavigation` | `RepositoryList`, `ScanHistory`, `FindingList`, `OccurrenceList`, `StatusHistory`            |
| `Button`         | `StartScan`, `FindingsPage`, `ChangeStatus`                                                  |
| `TextLink`       | `RepositoryList`, `RepositoryPage`, `ScanPage`, `FindingsPage`, `FindingPage` and 4 more     |
| `ExternalLink`   | `RepositoryList`, `RepositoryPage`, `ScanPage`, `OccurrenceList`                             |
| `EmptyState`     | `RepositoryList`, `ScanHistory`, `FindingList`, `OccurrenceList`, `StatusHistory` and 2 more |
| `LoadError`      | `RepositoryPage`, `ScanPage`, `FindingPage`                                                  |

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
