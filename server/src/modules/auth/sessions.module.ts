import { Module } from '@nestjs/common';
import { RequestRedisModule } from '../../redis/redis.module.js';
import { SessionStore } from './session-store.js';

/** Sessions without the rest of the sign-in: the worker ends them but never creates tokens. */
@Module({
  imports: [RequestRedisModule],
  providers: [SessionStore],
  exports: [SessionStore],
})
export class SessionsModule {}
