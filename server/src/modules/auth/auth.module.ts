import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';
import { RequestRedisModule } from '../../redis/redis.module.js';
import { GitHubModule } from '../github/github.module.js';
import { UserAccessSyncModule } from '../installations/user-access-sync.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthCookies } from './auth-cookies.js';
import { JWT_ISSUER, SESSION_TTL_SECONDS } from './auth.constants.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginAttemptStore } from './login-attempt-store.js';
import { OriginGuard } from './origin.guard.js';
import { SessionStore } from './session-store.js';
import { SessionGuard } from './session.guard.js';

@Module({
  imports: [
    GitHubModule,
    UsersModule,
    UserAccessSyncModule,
    RequestRedisModule,
    // Applied only where ThrottlerGuard is used: the sign-in endpoints.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<ApiEnvironmentVariables, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
        signOptions: { algorithm: 'HS256', issuer: JWT_ISSUER, expiresIn: SESSION_TTL_SECONDS },
        // The algorithm is fixed here, so the header of a token cannot choose it.
        verifyOptions: { algorithms: ['HS256'], issuer: JWT_ISSUER },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthCookies,
    AuthService,
    LoginAttemptStore,
    SessionStore,
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [SessionStore],
})
export class AuthModule {}
