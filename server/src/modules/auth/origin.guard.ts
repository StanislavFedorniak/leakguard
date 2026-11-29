import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Second line of CSRF defence after SameSite=Lax: browsers always send `Origin`
 * with state-changing requests and scripts cannot forge it.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService<ApiEnvironmentVariables, true>) {}

  canActivate(context: ExecutionContext): boolean {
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
