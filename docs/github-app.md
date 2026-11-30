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
   | Webhook → Active, URL, secret                          | See [below](#webhooks); Off works without a tunnel    |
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

5. Put everything into `.env` in the repository root, next to the generated JWT and webhook secrets
   (run this command once for each of them):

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
   GITHUB_WEBHOOK_SECRET=<another generated value>
   FINGERPRINT_PEPPER=<one more generated value>
   ```

6. Apply the migrations (see the README), run `npm run dev` and open `http://localhost:5173`, not port 3000: the callback and the cookies
   belong to the origin of the client, and Vite forwards `/api` to the server.

Never change `FINGERPRINT_PEPPER` later: all findings would look new.

In production give `GITHUB_APP_PRIVATE_KEY` and `FINGERPRINT_PEPPER` only to the worker and `GITHUB_APP_CLIENT_SECRET`,
`JWT_SECRET` and `GITHUB_WEBHOOK_SECRET` only to the API. `APP_URL` must use https, the callback URL is
`<APP_URL>/api/v1/auth/github/callback` and the setup URL is `<APP_URL>/api/v1/auth/github`. Set `TRUSTED_PROXY_HOPS` to the number of reverse proxies
in front of the API. Otherwise all users share the rate limit of the proxy address.

If GitHub answers that the `redirect_uri` is not associated with the application, the callback URL
in the form differs from the one above.

## Webhooks

GitHub must reach the API from the internet, so local development needs a tunnel. Without webhooks
everything still works, but changes are noticed at the next sign-in or at night.

1. Start a tunnel to the API, for example with
   [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/),
   and leave it running. The tunnel must not change the body: the signature covers its exact bytes.

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```

2. In the settings of the app switch on **Webhook → Active** and fill in:
   - **Webhook URL**: `https://<address of the tunnel>/api/v1/webhooks/github`, in production
     `<APP_URL>/api/v1/webhooks/github`;
   - **Secret**: the value of `GITHUB_WEBHOOK_SECRET`;
   - **SSL verification**: enabled.
3. Under **Permissions & events** subscribe to **Push**. GitHub sends `installation`,
   `installation_repositories` and `github_app_authorization` to every app.

**Advanced → Recent Deliveries** shows the answers of the API (202 is success) and can redeliver.
The address of a quick tunnel changes with every start, and the API is public while it runs.
