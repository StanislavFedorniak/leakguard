# Calibration corpus

A labeled set of realistic repository files used to calibrate and regression-test the
scoring model (`npm run calibrate -w @leakguard/detector`, see
[`docs/detector-calibration.md`](../../../../docs/detector-calibration.md)).

## Layout

- `files/*.tpl`: file templates.
- `manifest.json`: for each template, the **virtual repository path** it is scanned
  under (`.env`, `src/config.ts`, `test/fixtures/users.json`, ...) and a short
  description. Path context is part of the model, and storing real `.env` or `*.key`
  files here would collide with `.gitignore` and with secret scanners.

## Placeholders

The repository never contains a literal token. Every random-looking value is written as
a placeholder and generated at load time by a seeded PRNG
(`test/helpers/fake-secrets.ts`; values start with `FAKE` where the format allows it):

| Placeholder                | Meaning                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `<<secret:KIND:SEVERITY>>` | A labeled secret (positive) with its expected severity                                                               |
| `<<value:KIND>>`           | A generated value that is **not** a secret: UUID, SHA, integrity hash, ciphertext, the AWS documentation example key |

`KIND` is one of the generators in `calibration/corpus.ts` (`github-pat`, `aws-access-key-id`,
`password`, `hex32`, `uuid`, `sha256`, ...). The seed of each file is derived from its
template name, so adding a file does not change the values in the others.

Everything else in a template is literal: placeholders (`changeme`, `<your-key>`,
`${VAR}`, `{{ .Values.x }}`), variable references and UI strings are the hard negatives.

## What counts as a positive

A value is a positive if it would grant access in a real repository: a credential in a
valid format that is not a placeholder, a reference or ciphertext, **regardless of where
it appears**. A real-format key in a test fixture is still a positive (low severity):
format-valid keys in tests are often copies of real ones. A visibly dummy value in a
test (`test-password-123`) is a negative.

## Severity rubric

Credential classes:

- **A (broad access):** GitHub tokens, AWS key pairs, live Stripe keys, private keys,
  database and service passwords, signing secrets, OAuth client secrets, cloud
  connection keys.
- **B (limited scope):** Google/Firebase API keys, Slack tokens and webhooks, JWTs,
  generic third-party API keys, webhook secrets.
- **C (test mode):** Stripe test keys.

Locations:

- **S (secrets/config file):** `.env*`, `appsettings*.json`, `config/*`, compose files,
  Kubernetes Secrets, `*.tfvars`, credential files, private key files.
- **N (other code):** source code, scripts, CI files, infrastructure code.
- **T (tests and docs):** `test/`, fixtures, mocks, examples, Markdown.

|       | S        | N      | T   |
| ----- | -------- | ------ | --- |
| **A** | critical | high   | low |
| **B** | high     | medium | low |
| **C** | medium   | medium | low |

The rubric is fixed **before** calibration; the labels are not adjusted to what the
detector reports. Known detector gaps (for example a password in a `redis://` URI) are
kept as positives, so recall is not overstated.
