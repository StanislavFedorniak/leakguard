import { createPrivateKey } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

/** Environment of every process. The app refuses to start if any variable is invalid. */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsString()
  @Matches(/^postgres(ql)?:\/\//, { message: 'DATABASE_URL must be a postgres:// URL' })
  DATABASE_URL: string;

  @IsString()
  @Matches(/^rediss?:\/\//, { message: 'REDIS_URL must be a redis:// or rediss:// URL' })
  REDIS_URL: string;
}

/** Environment of the HTTP API. The worker does not need (and does not get) these secrets. */
export class ApiEnvironmentVariables extends EnvironmentVariables {
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  /** Number of reverse proxies in front of the API; needed to see the real client address. */
  @IsInt()
  @Min(0)
  @Max(5)
  TRUSTED_PROXY_HOPS: number = 0;

  /** Public origin that serves both the client and, under /api, this server. */
  @IsString()
  @Matches(/^https?:\/\/[^/?#@\s]+$/, {
    message: 'APP_URL must be an http(s) origin without a path or a trailing slash',
  })
  APP_URL: string;

  @IsString()
  @IsNotEmpty()
  GITHUB_APP_CLIENT_ID: string;

  @IsString()
  @IsNotEmpty()
  GITHUB_APP_CLIENT_SECRET: string;

  /** Last part of the public page of the app, https://github.com/apps/<slug>. */
  @IsString()
  @Matches(/^[a-z\d]+(-[a-z\d]+)*$/, { message: 'GITHUB_APP_SLUG must be a slug' })
  GITHUB_APP_SLUG: string;

  /** Signs webhooks. Anyone who knows it can forge them. */
  @IsString()
  @MinLength(32)
  GITHUB_WEBHOOK_SECRET: string;

  @IsString()
  @MinLength(32)
  JWT_SECRET: string;
}

/** Environment of the worker. Only the worker acts as the app, so only it has the key. */
export class WorkerEnvironmentVariables extends EnvironmentVariables {
  /** GitHub accepts the client id as the issuer of app tokens. */
  @IsString()
  @IsNotEmpty()
  GITHUB_APP_CLIENT_ID: string;

  /** PEM file encoded as base64: a multi-line value does not survive every .env parser. */
  @IsString()
  @IsNotEmpty()
  GITHUB_APP_PRIVATE_KEY: string;

  /** Key of the fingerprints. Another value makes every known secret look new. */
  @IsString()
  @MinLength(32)
  FINGERPRINT_PEPPER: string;

  /** Files of one scan; the most sensitive ones are taken first. */
  @IsInt()
  @Min(1)
  @Max(50_000)
  SCAN_MAX_FILES: number = 5000;

  /** Commits of the history read by a scan. */
  @IsInt()
  @Min(1)
  @Max(1000)
  SCAN_MAX_COMMITS: number = 100;

  @IsInt()
  @Min(1024)
  @Max(1_048_576) // The detector accepts no more.
  SCAN_MAX_FILE_BYTES: number = 1_048_576;

  /** How long a scan waits for more pushes, and for GitHub to show the last one everywhere. */
  @IsInt()
  @Min(0)
  @Max(600_000)
  SCAN_PUSH_DELAY_MS: number = 5000;
}

export function decodePrivateKey(value: string): string {
  return Buffer.from(value, 'base64').toString('utf8');
}

function isRsaPrivateKey(pem: string): boolean {
  try {
    return createPrivateKey(pem).asymmetricKeyType === 'rsa';
  } catch {
    return false;
  }
}

/**
 * Validates raw environment variables and converts them to typed values.
 * Error messages name the variable but never include its value, so secrets do not end up in logs.
 */
function validate<T extends EnvironmentVariables>(
  schema: new () => T,
  config: Record<string, unknown>,
): T {
  const env = plainToInstance(schema, config, { enableImplicitConversion: true });
  const errors = validateSync(env, { skipMissingProperties: false });

  if (errors.length > 0) {
    const details = errors
      .map((error) => `${error.property}: ${Object.values(error.constraints ?? {}).join('; ')}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${details}`);
  }

  return env;
}

export function validateWorkerEnv(config: Record<string, unknown>): WorkerEnvironmentVariables {
  const env = validate(WorkerEnvironmentVariables, config);
  if (!isRsaPrivateKey(decodePrivateKey(env.GITHUB_APP_PRIVATE_KEY))) {
    throw new Error(
      'Invalid environment variables:\nGITHUB_APP_PRIVATE_KEY: must be an RSA private key (PEM) in base64',
    );
  }
  return env;
}

export function validateApiEnv(config: Record<string, unknown>): ApiEnvironmentVariables {
  const env = validate(ApiEnvironmentVariables, config);
  // Without https the session cookie would travel in plain text.
  if (env.NODE_ENV === NodeEnv.Production && !env.APP_URL.startsWith('https://')) {
    throw new Error('Invalid environment variables:\nAPP_URL: must use https in production');
  }
  return env;
}
