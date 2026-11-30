# Webhooks

GitHub reports changes of installations and pushes to `POST /api/v1/webhooks/github`. To set it up, see
[github-app.md](github-app.md).

## A webhook is a signal, not data

Only the event, the action, the installation id and, depending on the event, the id of the user or of
the repository are taken from a webhook. The worker then reads the current state from GitHub and stores that. If `G` is
the state on GitHub, processing any event about an installation is `f(s) = G`, whatever the state `s`
was. Therefore

- `f(f(s)) = f(s)`: a repeated delivery changes nothing;
- the order of deliveries does not matter, the last read wins;
- a replayed webhook cannot bring an old state back;
- the payload, which may contain secrets in commit messages, is never stored.

| Event                       | What the worker does                                                  |
| --------------------------- | --------------------------------------------------------------------- |
| `installation`              | Queues a synchronization of the installation                          |
| `installation_repositories` | The same                                                              |
| `push`                      | Queues a scan of the repository if the default branch has changed     |
| `github_app_authorization`  | `revoked`: forgets the access of the user and ends all their sessions |
| anything else, e.g. `ping`  | Nothing; the delivery is stored as `skipped`                          |

The branch in a `push` only decides whether the delivery is `skipped`. What has been pushed is found
out by comparing the repository with its last scan, see [scanning.md](scanning.md).

## Sequence

```mermaid
sequenceDiagram
    participant GitHub
    participant API
    participant DB as PostgreSQL
    participant Queue as Redis queues
    participant Worker

    GitHub->>API: POST, X-Hub-Signature-256, X-GitHub-Delivery
    API->>API: HMAC-SHA256 of the raw body, compared in constant time
    alt invalid signature
        API-->>GitHub: 401
    end
    API->>DB: insert the delivery (received), unless it is known
    API->>Queue: webhook-delivery (delivery id)
    API-->>GitHub: 202
    Queue->>Worker: webhook-delivery
    Worker->>Queue: installation-sync (installation id)
    Worker->>DB: delivery is processed
    Queue->>Worker: installation-sync
    Worker->>GitHub: GET /app/installations/:id
    alt 404, confirmed by GET /app
        Worker->>DB: mark as deleted, remove access and memberships
    else suspended
        Worker->>DB: store suspended_at
    else active
        Worker->>GitHub: complete list of repositories
        Worker->>DB: one transaction: installation, repositories, roles
    end
```

The stored delivery is an outbox. PostgreSQL and Redis have no common transaction, so a job can be
lost after the row was written. Every minute the worker queues again whatever has been `received` for
more than a minute.

```mermaid
stateDiagram-v2
    [*] --> received: valid, needs an action
    [*] --> skipped: valid, nothing to do
    received --> processed: done
    received --> received: queued again after a minute
    received --> failed: five attempts failed
    failed --> received: redelivered on GitHub
    processed --> [*]: 30 days
    skipped --> [*]: 30 days
    failed --> [*]: 30 days
```

## Scheduled tasks

They run in the worker. The schedule is stored in Redis by task name, so several workers share it.

| Task                      | When (UTC)   | Purpose                                                                                                 |
| ------------------------- | ------------ | ------------------------------------------------------------------------------------------------------- |
| `requeue-deliveries`      | every minute | The outbox, see above                                                                                   |
| `reconcile-installations` | 03:00        | GitHub does not repeat webhooks, so those sent while the API was down are lost. Synchronizes everything |
| `purge`                   | 03:30        | Erases installations deleted more than 30 days ago with their findings, and deliveries of that age      |

An uninstalled app disappears for everybody at once, but the findings stay for 30 days. A new
installation has a new id and takes the repositories over by their GitHub ids, so the findings and
their history come back and the purge of the old installation does not reach them.

## Threats

| Threat                                                | Defence                                                                                   | Automated test                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Forged webhook                                        | HMAC-SHA256 with a secret of at least 32 characters                                       | foreign, missing and malformed signatures              |
| Signature guessed byte by byte                        | `timingSafeEqual`                                                                         | no                                                     |
| Body parsed differently than it was signed            | The raw bytes are verified; anything else than `application/json` is refused              | reformatted JSON, invalid UTF-8                        |
| Exception from the session and `Origin` checks abused | One decorator combines the exception with the signature check                             | other endpoints stay closed                            |
| Replayed body with a new delivery id                  | It only causes one more read of GitHub, or a sign-out of the user who withdrew the access | any order and repetition of events                     |
| Huge or compressed body                               | 5 MB limit, no decompression                                                              | 6 MB, gzip                                             |
| Wrong app credentials look like a deletion            | 404 counts only if `GET /app` succeeds with the same credentials                          | 404 with every failure of `GET /app`                   |
| Failed GitHub request taken for an answer             | Nothing changes without a complete answer                                                 | unavailable installation, failing list                 |
| Lost job                                              | Outbox and nightly reconciliation                                                         | silent queue, lost webhooks                            |
| Secrets in the payload                                | The payload is not stored and not quoted in errors                                        | search for a marker in the database, Redis and the log |

The worker does not receive the webhook secret, and the API does not receive the private key.

## Limitations

- Nothing is known about events between a lost webhook and the nightly reconciliation, or the next push.
- A webhook that failed five times is not repeated automatically. The nightly reconciliation covers
  installations. For a withdrawn authorization the access is already removed by then, but a session
  may live until it expires, at most 8 hours.
- A sign-in that overlaps with a withdrawal by seconds may be stored after it. The session and the
  access then last until the session expires.
- A sign-in during a suspension stores that the user has access to nothing there. After the
  suspension ends, that user has to refresh the access.
- A database belongs to one GitHub App. With the credentials of another valid app all installations
  look deleted, and the nightly reconciliation would hide them.
- The payload of a push may be larger than 5 MB (thousands of commits or files) and is then refused.
  The next push or the nightly reconciliation makes up for it.
- Events about members, teams and renamed repositories are not received; the app asks for no
  permissions for them.
