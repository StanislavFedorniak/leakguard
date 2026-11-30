import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';

const SKIPS_ORIGIN_CHECK = 'skipsOriginCheck';

/** Only for endpoints that other servers call and that do not use cookies. */
export const SkipOriginCheck = () => SetMetadata(SKIPS_ORIGIN_CHECK, true);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Second line of CSRF defence after SameSite=Lax: browsers always send `Origin`
 * with state-changing requests and scripts cannot forge it.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService<ApiEnvironmentVariables, true>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(SKIPS_ORIGIN_CHECK, targets)) {
      return true;
    }
    const req = context.switchToHttp().getRequest<Request>();
    if (
      !SAFE_METHODS.has(req.method) &&
      req.headers.origin !== this.config.get('APP_URL', { infer: true })
    ) {
      throw new ForbiddenException('Invalid origin');
    }
    return true;
  }
}
