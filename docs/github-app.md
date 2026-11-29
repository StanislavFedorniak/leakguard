# Registering the GitHub App

LeakGuard signs users in through a GitHub App. Every deployment registers its own.

1. Open **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Fill in the form. Anything not listed stays empty or switched off.

   | Field                                                  | Value for local development                           |
   | ------------------------------------------------------ | ----------------------------------------------------- |
   | GitHub App name                                        | Any unique name, e.g. `leakguard-dev-<your login>`    |
   | Homepage URL                                           | `http://localhost:5173`                               |
   | Callback URL                                           | `http://localhost:5173/api/v1/auth/github/callback`   |
   | Expire user authorization tokens                       | On                                                    |
   | Request user authorization (OAuth) during installation | Off: sign-in must start on our side to have a `state` |
   | Setup URL                                              | `http://localhost:5173/api/v1/auth/github`            |
   | Redirect on update                                     | On                                                    |
   | Webhook → Active                                       | Off (not used yet)                                    |
   | Repository permissions → Contents                      | Read-only                                             |
   | Repository permissions → Metadata                      | Read-only (selected automatically)                    |
   | Where can this GitHub App be installed?                | Only on this account, unless others need to test it   |

3. On the page of the app copy the **Client ID** (not the App ID) and choose
   **Generate a new client secret**. GitHub shows the secret only once.
4. Generate a private key. The browser downloads a `.pem` file: keep it outside the repository.
   Encode it as one line of base64:

   ```bash
   node -e "console.log(fs.readFileSync(process.argv[1]).toString('base64'))" path/to/key.pem
   ```

5. Put everything into `.env` in the repository root, next to a generated JWT secret:

   ```bash
   node -e "console.log(crypto.randomBytes(48).toString('base64url'))"
   ```

   ```dotenv
   APP_URL=http://localhost:5173
   GITHUB_APP_CLIENT_ID=<client id>
   GITHUB_APP_CLIENT_SECRET=<client secret>
   GITHUB_APP_SLUG=<last part of https://github.com/apps/...>
   GITHUB_APP_PRIVATE_KEY=<base64 of the .pem file>
   JWT_SECRET=<generated value>
   ```

6. Apply the migrations (see the README), run `npm run dev` and open `http://localhost:5173`, not port 3000: the callback and the cookies
   belong to the origin of the client, and Vite forwards `/api` to the server.

In production give `GITHUB_APP_PRIVATE_KEY` only to the worker and `GITHUB_APP_CLIENT_SECRET` and
`JWT_SECRET` only to the API. `APP_URL` must use https, the callback URL is
`<APP_URL>/api/v1/auth/github/callback` and the setup URL is `<APP_URL>/api/v1/auth/github`. Set `TRUSTED_PROXY_HOPS` to the number of reverse proxies
in front of the API. Otherwise all users share the rate limit of the proxy address.

If GitHub answers that the `redirect_uri` is not associated with the application, the callback URL
in the form differs from the one above.
