/**
 * Context heuristics: signals that do not depend on the secret's format but on
 * where it appears (file path, variable name) and what it looks like (placeholder).
 */

export interface PathSignals {
  /** 1 when the file usually holds configuration or secrets, otherwise 0. */
  readonly sensitivePath: number;
  /** 1 when the file is a test, fixture, example or documentation, otherwise 0. */
  readonly testPath: number;
}

const DEFAULT_IGNORED_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', '.git']);

const LOCK_FILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'composer.lock',
  'gemfile.lock',
  'cargo.lock',
  'poetry.lock',
  'pipfile.lock',
  'go.sum',
  'packages.lock.json',
]);

const SENSITIVE_BASENAMES: readonly RegExp[] = [
  /^\.env(\..+)?$/,
  /^appsettings(\..+)?\.json$/,
  /^web\.config$/,
  /^docker-compose(\..+)?\.ya?ml$/,
  /^compose\.ya?ml$/,
  /^secrets?(\..+)?\.(ya?ml|json)$/,
  /^credentials(\..+)?$/,
  /^\.(npmrc|pypirc|netrc|pgpass)$/,
  /\.(pem|key|p12|pfx|tfvars)$/,
  /^(application|settings|config)(\..+)?\.(ya?ml|json|properties|toml|ini)$/,
];

const SENSITIVE_DIRS = new Set(['config', 'configs', 'conf', 'secrets', '.aws', '.ssh']);

const TEST_DIRS = new Set([
  'test',
  'tests',
  '__tests__',
  'spec',
  'specs',
  'fixtures',
  '__fixtures__',
  'testdata',
  'mocks',
  '__mocks__',
  'examples',
  'example',
  'samples',
  'docs',
]);

const TEST_BASENAMES: readonly RegExp[] = [
  /\.(example|sample|template|dist|tmpl)$/,
  /^\.env\.(example|sample|template|dist)$/,
  /\.(test|spec)\.[a-z]+$/,
  /_test\.(go|py)$/,
  /^test_.+\.py$/,
  /\.md$/,
];

/** Keyword that marks a variable name or a label as holding a secret. */
export const SECRET_KEYWORD_SOURCE =
  '(?:secret|token|passw(?:or)?d|pwd|api[_-]?key|access[_-]?key|private[ _-]?key|credential|auth[_-]?key|signing[_-]?key|encryption[_-]?key)';

const SECRET_KEYWORD = new RegExp(SECRET_KEYWORD_SOURCE, 'i');

/** Last word of a name that describes a secret instead of holding it: `tokenTtl`, `secretName`. */
const NON_SECRET_SUFFIXES = new Set([
  'name',
  'id',
  'ref',
  'ttl',
  'expiry',
  'audience',
  'url',
  'path',
  'field',
  'cookie',
  'header',
  'pattern',
  'length',
  'type',
]);

/** How many characters to the left of a secret are inspected for a keyword. */
const KEYWORD_WINDOW = 80;

/** Values that are obviously not real secrets when they make up the whole value. */
const PLACEHOLDER_VALUES = new Set([
  'password',
  'passwd',
  'secret',
  'changeme',
  'changeit',
  'pass',
  'admin',
  'root',
  'postgres',
  'test',
  'example',
  'dummy',
  'undefined',
  'null',
  'none',
  'true',
  'false',
  'token',
]);

/** Substrings and shapes typical for placeholders in examples and templates. */
const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /example/i,
  /change[_-]?me/i,
  /placeholder/i,
  /dummy/i,
  /your[_-]/i,
  // Bounded repetitions keep these linear even on long values such as PEM bodies.
  /<[^<>]{1,64}>/, // <your-key>
  /\$\{[^{}]{1,64}\}/, // ${VAR}
  /^\$\{[A-Za-z_]\w{0,63}(?:$|:[?+=-])/, // ${VAR:?message}, cut at the first space
  /^ENC\[/, // sops ciphertext
  /^\/\^/, // a regex literal: /^(?=.*[A-Z])...
  /^\d{1,6}\s?(?:ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hours?|d|days?|w|weeks?)$/i,
  /\{\{[^{}]{1,64}\}\}/, // {{ var }}
  /%[A-Z_]{1,64}%/, // %VAR%
  /x{4,}/i,
  /\*{3,}/,
  /\.{3,}/,
  /0{8,}/,
  /(process\.env|os\.environ|getenv|env\[|ENV\[)/,
];

/** `getToken()`, `readSecret(`: a function call, not a literal. */
const FUNCTION_CALL = /^[A-Za-z_$][\w$.]*\(/;
const IDENTIFIER = /^[A-Za-z_$][\w$]{0,31}$/;
/**
 * `string):`, `password})`, `openai_api_key)\n`: an identifier that closes a parameter or
 * argument list; `Configuration[`: an index access cut at the opening quote.
 */
const CODE_REFERENCE = /^[A-Za-z_$][\w$.]{0,63}(?:[\]}]{0,2}\)[:;{})\]]{0,3}(?:\\n)?|\[)$/;
/** `tls-certificate`, `refresh_token`, `test-password-123`: plain words, not random text. */
const WORDS = /^[A-Za-z]{1,32}(?:[-_][A-Za-z]{1,32}){1,8}(?:[-_]\d{1,4})?$/;

/**
 * `config.secret`, `this.password`, `response.data.token`: a property access.
 * Segments are short identifiers, which tells it apart from dotted tokens like JWTs.
 */
function isPropertyAccess(value: string): boolean {
  const segments = value.split('.');
  return segments.length > 1 && segments.every((segment) => IDENTIFIER.test(segment));
}

/**
 * True for names that contain a secret-like word but cannot hold a secret:
 * `secretName`, `TOKEN_EXPIRY`, `credentialsId`, `existingSecret`.
 */
export function isNonSecretName(name: string): boolean {
  const words = name
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[_.-]+/)
    .filter((word) => word.length > 0);
  // `existingSecret` in Helm charts is the name of a Kubernetes Secret.
  return NON_SECRET_SUFFIXES.has(words.at(-1) ?? '') || words.join('_') === 'existing_secret';
}

/** Normalizes a path: forward slashes, lower case, no leading `./` or `/`. */
export function normalizePath(path: string): string {
  return path
    .replaceAll('\\', '/')
    .toLowerCase()
    .replace(/^(\.\/|\/)+/, '');
}

function splitPath(path: string): { dirs: string[]; basename: string } {
  const segments = normalizePath(path).split('/');
  const basename = segments.pop() ?? '';
  return { dirs: segments, basename };
}

/** Vendored code, build output and lock files are skipped by default. */
export function isIgnoredByDefault(path: string): boolean {
  const { dirs, basename } = splitPath(path);
  return dirs.some((dir) => DEFAULT_IGNORED_DIRS.has(dir)) || LOCK_FILES.has(basename);
}

export function pathSignals(path: string): PathSignals {
  const { dirs, basename } = splitPath(path);
  const isTest =
    dirs.some((dir) => TEST_DIRS.has(dir)) || TEST_BASENAMES.some((re) => re.test(basename));
  const isSensitive =
    !isTest &&
    (dirs.some((dir) => SENSITIVE_DIRS.has(dir)) ||
      SENSITIVE_BASENAMES.some((re) => re.test(basename)));
  return { sensitivePath: isSensitive ? 1 : 0, testPath: isTest ? 1 : 0 };
}

/**
 * 1 when a secret-like keyword appears in the text right before the value
 * (`DB_PASSWORD=`, `"apiKey": `, `-----BEGIN PRIVATE KEY-----`), otherwise 0.
 */
export function keywordSignal(textBefore: string): number {
  return SECRET_KEYWORD.test(textBefore.slice(-KEYWORD_WINDOW)) ? 1 : 0;
}

/**
 * Likelihood in [0, 1] that the value is a placeholder rather than a real secret:
 * 1 for known placeholders and code references, 0.5 for weak hints
 * (only letters, only digits or plain words), 0 otherwise.
 */
export function placeholderSignal(value: string): number {
  const trimmed = value.trim();
  if (PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) {
    return 1;
  }
  if (
    PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed)) ||
    FUNCTION_CALL.test(trimmed) ||
    CODE_REFERENCE.test(trimmed) ||
    isPropertyAccess(trimmed)
  ) {
    return 1;
  }
  if (WORDS.test(trimmed)) {
    return SECRET_KEYWORD.test(trimmed) ? 1 : 0.5;
  }
  if (/^[A-Za-z]+$/.test(trimmed) || /^\d+$/.test(trimmed)) {
    return 0.5;
  }
  return 0;
}
