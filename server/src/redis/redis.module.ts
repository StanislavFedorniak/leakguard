import { Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis, type RedisOptions } from 'ioredis';
import type { EnvironmentVariables } from '../config/env.validation.js';

/** Injection token of the ioredis connection used by BullMQ. */
export const REDIS_CONNECTION = Symbol('REDIS_CONNECTION');

/** Injection token of the ioredis connection that serves HTTP requests (sessions). */
export const REQUEST_REDIS = Symbol('REQUEST_REDIS');

function createRedis(url: string, options: RedisOptions): Redis {
  const redis = new Redis(url, options);
  // Without a listener ioredis prints unhandled error events. Only the error code
  // is logged: it never contains the connection URL with the password.
  redis.on('error', (error: NodeJS.ErrnoException) =>
    Logger.warn(`Connection error: ${error.code ?? error.name}`, 'Redis'),
  );
  return redis;
}

/**
 * Redis connections. BullMQ 6 cannot `require` ioredis from native ESM,
 * so the client is constructed here and handed to BullMQ as an instance.
 */
@Module({
  providers: [
    {
      provide: REDIS_CONNECTION,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        createRedis(config.get('REDIS_URL', { infer: true }), {
          // Required by BullMQ: blocking commands must wait for reconnection instead of failing.
          maxRetriesPerRequest: null,
          connectionName: 'leakguard',
        }),
    },
  ],
  exports: [REDIS_CONNECTION],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CONNECTION) private readonly redis: Redis) {}

  /** Nest shuts down dependents first, so the queues are already closed at this point. */
  async onApplicationShutdown(): Promise<void> {
    if (this.redis.status !== 'end') {
      await this.redis.quit();
    }
  }
}

/** Connection for HTTP requests: when Redis is down they must fail fast instead of hanging. */
@Module({
  providers: [
    {
      provide: REQUEST_REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        createRedis(config.get('REDIS_URL', { infer: true }), {
          maxRetriesPerRequest: 1,
          commandTimeout: 1_000,
          connectionName: 'leakguard-api',
        }),
    },
  ],
  exports: [REQUEST_REDIS],
})
export class RequestRedisModule implements OnApplicationShutdown {
  constructor(@Inject(REQUEST_REDIS) private readonly redis: Redis) {}

  onApplicationShutdown(): void {
    this.redis.disconnect();
  }
}
