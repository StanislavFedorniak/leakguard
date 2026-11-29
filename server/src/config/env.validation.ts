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

  @IsString()
  @MinLength(32)
  JWT_SECRET: string;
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

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  return validate(EnvironmentVariables, config);
}

export function validateApiEnv(config: Record<string, unknown>): ApiEnvironmentVariables {
  const env = validate(ApiEnvironmentVariables, config);
  // Without https the session cookie would travel in plain text.
  if (env.NODE_ENV === NodeEnv.Production && !env.APP_URL.startsWith('https://')) {
    throw new Error('Invalid environment variables:\nAPP_URL: must use https in production');
  }
  return env;
}
