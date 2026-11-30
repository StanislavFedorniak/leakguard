# Repository access and roles

A user sees exactly the repositories they can access on GitHub. Membership of an organization is not
enough: it would expose the findings of private repositories the member cannot open.

## Formal model

- `R(i)`: active repositories of installation `i`.
- `Access(u) = { r | GitHub reports that u can access r }`, stored in `repository_access`.
- `Visible(u) = { r ∈ Access(u) | r is active, its installation is neither suspended nor deleted }`.
- Personal account: `owner(u, i) ⇔ accountId(i) = githubId(u)`.
- Organization: `owner(u, i) ⇔ R(i) ≠ ∅ ∧ ∀ r ∈ R(i): admin(u, r)`.

Everybody else GitHub reports for the installation is a `member`.

## Synchronization

Two processes know different things. The API acts for the user at sign-in and sees what the user can
access. The worker acts for the app and sees the complete list `R(i)`. Only the worker has the
private key of the app, so a compromised API cannot read repositories.

```mermaid
sequenceDiagram
    actor User
    participant API
    participant GitHub
    participant DB as PostgreSQL
    participant Queue as Redis queue
    participant Worker

    User->>API: sign-in callback
    API->>GitHub: exchange the code, GET /user
    API->>GitHub: GET /user/installations and their repositories
    GitHub-->>API: access of this user
    rect rgb(235, 245, 240)
        Note over API,DB: one transaction
        API->>DB: upsert installations and repositories
        API->>DB: replace access and memberships of the user
        API->>DB: lower roles that no longer hold
    end
    API->>Queue: installation-sync (GitHub id of the installation)
    API-->>User: session, redirect to the repositories
    Queue->>Worker: job
    Worker->>GitHub: GET /app/installations/:id
    Worker->>GitHub: installation token, GET /installation/repositories
    GitHub-->>Worker: complete list
    rect rgb(235, 245, 240)
        Note over DB,Worker: one transaction
        Worker->>DB: upsert repositories, mark missing ones as removed
        Worker->>DB: raise and lower organization roles
    end
```

- GitHub is read before the transaction starts. A failure fails the sign-in: no session is better
  than a session with outdated rights.
- Rows are locked in the order of their GitHub id, so parallel synchronizations do not deadlock.
- Jobs are deduplicated by installation. A request that arrives while a job runs starts one more,
  because the running job may have read the list before the change.
- A rate limit postpones the job until GitHub allows requests again. An installation whose
  repositories GitHub refuses to list is not retried.
- The same job runs after a webhook and every night, see [webhooks.md](webhooks.md).

## Role in an organization

The API may only lower a role and the worker may raise it, after the complete list. Otherwise the
admin of the visible part of the repositories would become an owner of all of them.

```mermaid
flowchart TD
    A([Access or repositories changed]) --> B{Organization?}
    B -- no --> C{"Account id equals<br/>the user's GitHub id?"}
    C -- yes --> O([owner])
    C -- no --> M([member])
    B -- yes --> D{"R(i) is not empty and<br/>admin of every repository?"}
    D -- no --> M
    D -- yes --> E{Already an owner?}
    E -- yes --> O
    E -- no --> F{Complete list just received?}
    F -- yes --> O
    F -- no --> M
```

## Setup URL

After an installation GitHub redirects the browser to the setup URL and adds `installation_id`, which
anyone can forge. Our setup URL is simply the sign-in endpoint, and the parameter is never read: the
access always comes from GitHub with the token of the user. "Refresh access" leads there too.

## Threats

| Threat                                         | Defence                                                     | Automated test                                    |
| ---------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------- |
| Reading a repository of a colleague            | Every query starts from `RepositoryAccessService.visibleTo` | list, search and filter by a foreign installation |
| Forged `installation_id`                       | Not read                                                    | a sign-in with a foreign id                       |
| Access kept after GitHub withdrew it           | Replaced at every sign-in; webhooks hide an installation    | withdrawn repository and installation, suspension |
| Partly read answer taken for the truth         | Reading before one transaction; the whole sign-in fails     | failing GitHub, failing write                     |
| Owner of the visible part becomes owner of all | Only a complete list may raise a role                       | hidden repository, incomplete list                |
| Personal account taken over by a login rename  | Accounts are compared by the numeric id                     | equal login, different id                         |
| Two sign-ins at once mix two answers           | The user row is locked                                      | parallel sign-ins with different answers          |
| Stolen API secrets used to read code           | The private key exists only in the worker                   | the API schema has no key, the worker requires it |
| Tokens in the database, Redis or logs          | Tokens live in memory; errors carry no details of GitHub    | search for the token in all tables, keys and logs |
| Wildcards or SQL in the search                 | Parameters, escaped `LIKE` patterns                         | `%`, `_`, `\`, a quote                            |

## Limitations

- Rights of a user are as old as the last sign-in, at most 8 hours. Webhooks report only what happens
  to the whole installation.
- A new repository in an organization lowers owners to members until they refresh their access: the
  system does not know yet whether they are its admins.
- In an organization the role `owner` needs a running worker.
- A repository removed from the installation is hidden from everybody, because access to it cannot
  be checked. Its findings are kept and come back with the repository.
- A user with more than 5000 repositories in one installation sees the first 5000.
