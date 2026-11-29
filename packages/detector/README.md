# @leakguard/detector

Platform-neutral secret detection engine used by the LeakGuard scan worker (Node.js)
and by the client-side "Check text" page (browser). It has no Node.js or DOM
dependencies: the TypeScript config compiles it with `types: []`.

## Usage

```ts
import { createDetector } from '@leakguard/detector';

const detector = createDetector({ disabledRuleIds: ['stripe-test-key'] });
const { detections, skipped } = detector.scan({ path: '.env', content });

for (const d of detections) {
  console.log(d.ruleId, d.severity, d.line, d.column, d.maskedPreview);
  // d.secret is a SecretValue: it serializes as "[REDACTED]".
  // Call d.secret.reveal() only to compute a fingerprint.
}
```

`scanText(input, options)` is a shortcut for one-off scans.

## Pipeline

1. **Pre-checks:** skip default-ignored paths (`node_modules/`, `vendor/`, `dist/`,
   `build/`, lock files), inputs over `maxContentLength` (1 MiB) and binary content
   (a NUL byte in the first 8 KiB).
2. **Keyword pre-filter:** a rule runs only if one of its lower-case keywords occurs
   in the file and then in the line.
3. **Matching:** single-line rules run line by line, and lines over `maxLineLength`
   (4096) are skipped. Multi-line rules (PEM keys) run on the whole content.
4. **Signals** (each in `[0, 1]`): rule confidence, normalized Shannon entropy,
   sensitive path, secret-like keyword before the value, test/example path, placeholder.
5. **Scoring:** `score = clamp(Σ wᵢ·sᵢ, 0, 1)`. Detections below `minScore` are dropped.
   Severity does not use the score (see [Severity](#severity)).
6. **Overlap resolution:** greedy selection by descending score, so a specific rule wins
   over `generic-secret-assignment` on the same value.

### Entropy

`H = −Σ pᵢ·log₂(pᵢ)`, normalized per charset (hex, base64, other):
`s = clamp((H − H_min) / (H_max − H_min))`, where `H_max = log₂(min(|alphabet|, length))`
and `H_min = floorRatio · H_max`.

### Default weights

Calibrated on the labeled corpus (see [Calibration](#calibration)); the expert starting
values are kept in `calibration/prior.ts` for comparison.

| Signal         | Weight | Expert prior |
| -------------- | ------ | ------------ |
| ruleConfidence | 0.70   | 0.70         |
| entropy        | 0.30   | 0.25         |
| sensitivePath  | 0.20   | 0.15         |
| keyword        | 0.05   | 0.15         |
| testPath       | −0.05  | −0.35        |
| placeholder    | −0.70  | −0.80        |

`minScore` = 0.4 (expert prior 0.3).

### Severity

`severity = M[credential class][location]`: what the credential opens × where it lies.
Well-known formats have a fixed class; generic matches derive it from the variable name.

|             | secrets/config file | other code | tests, docs |
| ----------- | ------------------- | ---------- | ----------- |
| `broad`     | critical            | high       | low         |
| `limited`   | high                | medium     | low         |
| `test-mode` | medium              | medium     | low         |

## Built-in rules

| Id                                           | Detects                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| `github-token`                               | GitHub classic (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`) and fine-grained tokens |
| `aws-access-key-id`                          | AWS access key IDs (`AKIA…`, `ASIA…`)                                           |
| `aws-secret-access-key`                      | AWS secret access keys next to an `aws_secret_access_key` label                 |
| `google-api-key`                             | Google API keys (`AIza…`)                                                       |
| `stripe-live-key` / `stripe-test-key`        | Stripe secret and restricted keys                                               |
| `slack-token` / `slack-webhook-url`          | Slack tokens (`xox?-…`) and incoming webhooks                                   |
| `jwt`                                        | JSON Web Tokens                                                                 |
| `private-key`                                | PEM private keys (RSA, EC, DSA, OpenSSH, PGP)                                   |
| `postgres-uri` / `mysql-uri` / `mongodb-uri` | Passwords in connection URIs                                                    |
| `sqlserver-connection-string`                | `Password=` in ADO.NET connection strings                                       |
| `redis-uri`                                  | Passwords in `redis://` / `rediss://` URIs                                      |
| `authorization-header`                       | Literal `Authorization: Bearer/Basic …` values                                  |
| `sql-password`                               | `WITH PASSWORD '…'` in SQL                                                      |
| `credential-call`                            | `define('DB_PASSWORD', '…')`, `env('X_SECRET', '…')`                            |
| `cli-password`                               | `docker login -p …`                                                             |
| `pgpass` / `docker-auth` / `key-file`        | `.pgpass`, Docker `config.json`, Rails `master.key` (path-bound rules)          |
| `generic-secret-assignment`                  | `password = …`, `"apiKey": "…"` and similar assignments                         |

Custom rules are validated by `compileCustomRule`, which rejects invalid syntax,
patterns that match the empty string, and patterns prone to catastrophic
backtracking (nested quantifiers, backreferences).

## Findings: fingerprinting and deduplication

```ts
import { groupDetections } from '@leakguard/detector';

const candidates = groupDetections(located, {
  // Server: HMAC-SHA256(secret, FINGERPRINT_PEPPER). Browser: createLocalFingerprinter().
  fingerprinter,
  suppressedFingerprints, // fingerprints marked as false_positive
});
```

- `normalizeSecret` trims single-line values and strips all whitespace from multi-line
  ones (PEM bodies are wrapped differently in different files).
- The fingerprint depends **only on the secret**, so one key in many files, commits or
  under different rules becomes one `FindingCandidate` with many occurrences.
  Rule, severity, score and preview come from the strongest occurrence: the worst
  severity first, then the highest score.
- Suppressed fingerprints are kept with `suppressed: true`. The caller records the
  occurrence but does not reopen the finding or alert.
- `createLocalFingerprinter()` is FNV-1a 64-bit for in-browser grouping only. It is
  unkeyed and must not be stored.

## Ignore paths

`IgnoreMatcher` implements `.gitignore` syntax without dependencies: `*`, `?`, `[...]`,
`**`, anchoring with `/`, directory-only patterns, `!` negation, and escapes. The last
matching rule wins, and nothing inside an ignored directory can be re-included.
`createDetector({ ignorePatterns })` uses it for user ignore paths, and
`detector.isIgnored(path)` lets callers skip downloading such files.

## Configuration files

- `findCommittedSensitiveFiles(paths)` reports committed `.env*` files (except templates
  such as `.env.example`), private keys, credentials files and Terraform state. Files
  under test or example paths are reported as `low`.
- `checkGitignore(rootGitignore, paths)` reports kinds of sensitive files that the root
  `.gitignore` does not cover, with suggested lines. `.env` is always expected. Nested
  `.gitignore` files are not considered.

## Calibration

```sh
npm run calibrate -w @leakguard/detector
```

Searches the weights and `minScore` on the labeled corpus in
`test/corpus/` (99 files, 98 synthetic secrets; see its README for the labeling rubric)
and writes [`docs/detector-calibration.md`](../../docs/detector-calibration.md).
The command exits with code 1 when the values in `src/scoring.ts` differ from the
calibrated ones.

- **Model.** A location is reported iff `max score(w) ≥ θ`. Candidates are collected once
  per rule (with all other rules disabled), so the search reproduces overlap resolution
  exactly and only has to recompute `Σ wᵢ·sᵢ` per grid point.
- **Objective (lexicographic).** max F₂ → min FP → min distance to the expert prior.
  F₂ weighs recall four times as much as precision.
- **Validation.** 5-fold cross-validation by files, plus a holdout corpus
  (`test/corpus-holdout/`) that is never used for rules or weights. The line-level
  comparison with gitleaks uses `--materialize DIR`, `--materialize-holdout DIR`,
  `--gitleaks report.json` and `--gitleaks-holdout report.json`.
- **History.** Earlier engine versions are frozen in `calibration/history.json` and shown
  in the iteration table of the report.

The calibration tooling uses Node APIs and has its own `tsconfig.calibration.json`;
the engine in `src/` stays platform-neutral.

## Tests

```sh
npm test -w @leakguard/detector
npm run test:cov -w @leakguard/detector   # coverage thresholds: 90 %
```

`calibration/calibration.test.ts` is the regression test: F₂ and recall of the default
configuration must stay ≥ 0.98 on the development corpus, every miss must be a known gap
that no rule matches, F₂ on the holdout must not drop, and the search model must predict
exactly what the real detector reports.

Tests use only synthetic secrets generated at runtime from a seeded PRNG
(`test/helpers/fake-secrets.ts`), so no token-shaped literal exists in the repository.
