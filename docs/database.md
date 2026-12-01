# Database

PostgreSQL 18, 15 tables. The schema is defined by the TypeORM entities in
`server/src/modules/*/*.entity.ts` and changed only through migrations
(`server/src/database/migrations`). `synchronize` is always off.

## ER diagram

Common columns (`id` uuid, `created_at`, `updated_at`) are omitted.

```mermaid
erDiagram
    app_user ||--o{ installation_member : "is"
    installation ||--o{ installation_member : "has"
    installation ||--o{ repository : "grants access to"
    app_user ||--o{ repository_access : "has"
    repository ||--o{ repository_access : "is visible through"
    installation ||--o{ custom_rule : "defines"
    installation ||--o{ rule_override : "adjusts"
    installation ||--o{ ignore_path : "ignores"
    repository |o--o{ ignore_path : "limits scope of"
    repository ||--o{ scan : "is scanned by"
    app_user |o--o{ scan : "requests"
    repository ||--o{ scanned_commit : "has"
    scan ||--o{ scanned_commit : "covers"
    repository ||--o{ finding : "has"
    finding ||--o{ finding_occurrence : "is seen at"
    scan |o--o{ finding_occurrence : "saw last"
    finding ||--o{ finding_status_change : "has history"
    app_user |o--o{ finding_status_change : "makes"
    app_user ||--o{ notification : "receives"
    finding |o--o{ notification : "causes"
    scan |o--o{ notification : "causes"

    app_user {
        bigint github_id UK
        varchar login
        varchar avatar_url
    }
    installation {
        bigint github_id UK
        varchar account_login
        account_type account_type
        timestamptz suspended_at
        timestamptz repositories_synced_at
        timestamptz deleted_at
    }
    installation_member {
        uuid installation_id FK
        uuid user_id FK
        member_role role
    }
    repository {
        bigint github_id UK
        uuid installation_id FK
        varchar full_name
        varchar default_branch
        boolean is_private
        timestamptz removed_at
    }
    repository_access {
        uuid user_id PK, FK
        uuid repository_id PK, FK
        boolean is_admin
    }
    scan {
        uuid repository_id FK
        scan_type type
        scan_status status
        varchar head_sha
        varchar rules_hash
        uuid requested_by_id FK
        integer files_total
        integer files_scanned
        integer files_skipped
        integer files_truncated
        integer commits_scanned
        integer new_findings
        timestamptz started_at
        timestamptz finished_at
        varchar error_code
    }
    scanned_commit {
        uuid repository_id FK
        uuid scan_id FK
        varchar sha
        timestamptz committed_at
    }
    finding {
        uuid repository_id FK
        finding_kind kind
        varchar fingerprint
        varchar rule_id
        varchar category
        severity severity
        finding_status status
        double score
        varchar masked_preview
        text_array suggestions
        timestamptz first_seen_at
        timestamptz last_seen_at
    }
    finding_occurrence {
        uuid finding_id FK
        uuid scan_id FK
        occurrence_source source
        varchar commit_sha
        varchar path
        integer start_line
        integer start_column
        integer end_line
        integer end_column
        varchar rule_id
        double score
        severity severity
    }
    finding_status_change {
        uuid finding_id FK
        finding_status from_status
        finding_status to_status
        uuid changed_by_id FK
        varchar comment
    }
    custom_rule {
        uuid installation_id FK
        varchar name
        varchar pattern
        boolean case_insensitive
        double confidence
        text_array keywords
        credential_class credential_class
        boolean enabled
    }
    rule_override {
        uuid installation_id PK, FK
        varchar rule_id PK
        boolean enabled
    }
    ignore_path {
        uuid installation_id FK
        uuid repository_id FK
        varchar pattern
    }
    notification {
        uuid user_id FK
        notification_type type
        uuid finding_id FK
        uuid scan_id FK
        timestamptz read_at
    }
    webhook_delivery {
        uuid delivery_id UK
        varchar event
        varchar action
        bigint installation_github_id
        bigint repository_github_id
        bigint user_github_id
        webhook_status status
    }
```

## Tables

| Table                   | Purpose                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `app_user`              | GitHub user who signed in (`user` is a reserved word)                                                    |
| `installation`          | GitHub App installation on a user or an organization; acts as a team. `deleted_at`: erased after 30 days |
| `installation_member`   | Membership with a role: `owner` or `member`                                                              |
| `repository`            | Repository the installation grants access to; `removed_at` is set when it is revoked                     |
| `repository_access`     | What GitHub last reported about a user and a repository, see [access.md](access.md)                      |
| `scan`                  | One run: type, status, counters, timing; the duration is derived from the timestamps                     |
| `scanned_commit`        | Commits whose diff was already scanned, so retries do not repeat the work                                |
| `finding`               | One problem in a repository: a secret, a committed sensitive file, a `.gitignore` gap                    |
| `finding_occurrence`    | Place where a finding was seen                                                                           |
| `finding_status_change` | Audit trail of the finding life cycle                                                                    |
| `custom_rule`           | User-defined regular expressions                                                                         |
| `rule_override`         | Built-in rules switched on or off by an installation                                                     |
| `ignore_path`           | Paths to skip, for an installation or a single repository                                                |
| `notification`          | In-app notifications                                                                                     |
| `webhook_delivery`      | Received webhooks, for idempotency and as an outbox, see [webhooks.md](webhooks.md)                      |

## Design decisions

**One table for all kinds of findings.** Secrets and configuration problems share the life
cycle, history, filters and statistics. `kind` is the discriminator. `masked_preview`, `score`
and `category` exist only for secrets, and a CHECK constraint enforces that.

**Deduplication key.** `finding` is unique by `(repository_id, fingerprint)`. The fingerprint is
an HMAC-SHA256 of the normalized secret or, for configuration problems, of
`config:<ruleId>:<path>`. One unique key therefore covers all kinds. See [scanning.md](scanning.md).

**Head and history occurrences.** `head` rows describe the current state of the branch: one per
position, updated by every full scan, so repeated scans do not add copies. `history` rows belong
to a commit. Two partial unique indexes enforce this. A finding without `head` rows is gone from
the branch but still exposed in the history.

**Built-in rules stay in code.** `packages/detector` is their only source. `rule_override` stores
just the deviations, so there is nothing to synchronize on deployment. The price: `rule_id` of a
built-in rule has no foreign key. `finding.rule_id` has none either, because findings outlive
custom rules.

**Normalization.** The schema is in third normal form with deliberate exceptions:

- `finding.severity`, `score`, `masked_preview` and `rule_id` repeat the strongest occurrence.
  Lists and the dashboard filter by severity on every request, and an aggregate over all
  occurrences would be needed otherwise. The scan updates them in the same transaction as the
  occurrences.
- `scan.new_findings` and the other counters are a snapshot of the run. They cannot be computed
  later, because findings change.
- `scanned_commit.repository_id` follows from `scan_id`, but the unique key needs it.

## Integrity rules enforced by the database

| Constraint                           | Rule                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `ck_finding_fingerprint`             | 64 lower-case hex digits: a raw secret cannot be stored there by mistake |
| `ck_finding_secret_fields`           | Preview, score and category are present exactly for secrets              |
| `ck_finding_suggestions`             | Suggestions only for `.gitignore` findings                               |
| `ck_finding_seen`                    | `last_seen_at` is not before `first_seen_at`                             |
| `ck_*_score`                         | Scores are in [0, 1]                                                     |
| `ck_finding_occurrence_start/_range` | Positions are 1-based, the end is not before the start                   |
| `ck_finding_status_change_*`         | Exactly one side of a transition is `open`, same as `canTransition`      |
| `ck_scan_started/_finished`          | Timestamps match the status                                              |
| `ck_scan_duration/_error/_counters`  | End after start, error code only for failed scans, counters not negative |
| `ck_scan_truncated/_rules_hash`      | Not negative; a SHA-256 in lower-case hex                                |
| `ck_custom_rule_*`                   | Confidence in [0, 1], pattern not blank                                  |
| `ck_notification_target`             | A notification refers to the finding or the scan its type requires       |
| `uq_scan_active_full`                | One queued or running full scan per repository; pushes are not limited   |
| `uq_scan_running`                    | One running scan of any type per repository                              |
| `uq_finding_occurrence_head/history` | One occurrence per position, see above                                   |
| `uq_ignore_path_*`                   | No duplicate patterns in a scope (NULLs are distinct, hence two indexes) |

The database does not check that `ignore_path.repository_id` belongs to the same installation.
The service layer does.

**Deletes.** Removing an installation cascades to everything it owns. Removing a user keeps the
audit trail and the scans with an empty reference. Removing a scan keeps its occurrences but
removes its `scanned_commit` rows, so those commits can be scanned again.

**Enums.** Native PostgreSQL enums sort in the order of declaration, so `ORDER BY severity DESC`
puts `critical` first. The values come from `packages/shared`.

**Indexes.** Every foreign key has an index, which a test verifies. `finding` has
`(repository_id, status, severity)` for the filtered list, `scan` and `notification` have
`(…, created_at)` for recent items, and partial indexes serve the unread counter and the
webhooks and scans waiting to be processed.

## What is never stored

- secrets, only a masked preview, a keyed hash and the location;
- file contents and webhook payloads (commit messages may contain secrets);
- GitHub tokens and user emails;
- error messages of scans, only codes.

A custom rule and a status comment are free text: the database cannot prevent a user from pasting a
secret there. The API refuses what the engine recognizes.

## Tests

`npm run test:integration -w @leakguard/server` runs against a real PostgreSQL. It applies and
reverts the migrations, compares the schema with the entities, and checks the constraints,
cascades and severity order. TypeORM compares CHECK constraints by name only, so a changed
expression needs a new constraint name or a manual migration.
