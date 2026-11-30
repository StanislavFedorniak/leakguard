# Authentication

Users sign in through the GitHub App (user-to-server OAuth, web flow with PKCE). The result is
a session: a JWT in an httpOnly cookie plus a record in Redis. To register the app, see
[github-app.md](github-app.md).

## Sign-in sequence

```mermaid
sequenceDiagram
    actor User
    participant Browser
    participant API
    participant Redis
    participant GitHub
    participant DB as PostgreSQL

    User->>Browser: Sign in with GitHub
    Browser->>API: GET /auth/github
    API->>API: random state and PKCE verifier
    API->>Redis: login:state = verifier (10 min)
    API-->>Browser: redirect, login cookie = state
    Browser->>GitHub: /login/oauth/authorize (state, code_challenge)
    User->>GitHub: approves
    GitHub-->>Browser: redirect with code and state
    Browser->>API: GET /auth/github/callback + login cookie
    API->>API: state equals the cookie?
    API->>Redis: GETDEL login:state
    Redis-->>API: verifier (only once)
    API->>GitHub: code, client secret, verifier
    GitHub-->>API: user access token
    API->>GitHub: GET /user
    GitHub-->>API: profile
    API->>DB: upsert app_user by github_id
    API->>GitHub: installations and repositories of the user
    API->>DB: replace the access of the user
    API->>Redis: session:sid = user id (8 h)
    API-->>Browser: session cookie = JWT(sub, sid), redirect
```

The GitHub token exists only in memory while the callback runs. What happens with the access:
[access.md](access.md). A repeated sign-in revokes the previous session of the browser.

## Checking a request

1. `OriginGuard`: a request that changes state must have `Origin` equal to `APP_URL`. The only
   exception is the webhook endpoint, which uses no cookies and checks a signature instead.
2. `SessionGuard`, registered globally: verifies the JWT (HS256, issuer, expiry), then looks up `sid`
   in Redis and compares the user id. Endpoints are closed unless marked `@Public()`.

A JWT alone cannot be withdrawn before it expires. The Redis record makes sign-out and
`SessionStore.revokeAll` effective at once, at the price of one Redis read per request. If Redis is
down the API answers 503: it fails closed. When a user withdraws the authorization on GitHub, the
worker calls `revokeAll`, see [webhooks.md](webhooks.md). The API uses its own Redis client with short timeouts,
because the BullMQ client waits for a reconnection indefinitely.

## Threats

| Threat                                              | Defence                                                      | Automated test                                             |
| --------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------- |
| Login CSRF: the victim finishes an attacker's login | `state` must match the cookie of the browser that started it | another browser's callback, with and without its own login |
| Replayed callback                                   | `GETDEL` makes a state single-use                            | a repeated callback                                        |
| Intercepted authorization code                      | PKCE S256, the verifier never leaves the server              | a code from another sign-in                                |
| Forged token, `alg: none`, other algorithm          | The algorithm is fixed on the server                         | forged, expired, HS512 and unsigned tokens                 |
| Token kept after sign-out                           | Session record in Redis                                      | a copied cookie after sign-out                             |
| Session theft through XSS                           | httpOnly cookie, nothing in `localStorage`                   | cookie attributes                                          |
| Cookie planted by a subdomain                       | `__Host-` prefix and `Secure` on https                       | no                                                         |
| CSRF                                                | `SameSite=Lax` and the `Origin` check                        | sign-out from a missing, foreign and look-alike origin     |
| Secrets in logs                                     | Only method, path without query and status are logged        | the log has no state, session or GitHub token              |
| Text injected through `?error=`                     | Fixed list of error codes on both sides                      | unknown codes                                              |
| Brute force and Redis flooding                      | 20 requests a minute per address on each sign-in endpoint    | the 21st request gets 429                                  |
| Account taken over after a login rename             | Users are matched by the numeric GitHub id                   | a renamed user                                             |

The HTTP tests (`server/test/auth`) run the whole application with real PostgreSQL and Redis and
a fake GitHub. The exchange with the real GitHub is covered by unit tests with a stubbed `fetch`.

## Limitations

- Profile and access changes of a user are noticed at the next sign-in, at most 8 hours later.
- The rate limiter keeps its counters in memory, so each API instance counts separately.
- A guest sees one 401 of `/auth/me` in the browser console: that is how the client learns that
  nobody is signed in.
