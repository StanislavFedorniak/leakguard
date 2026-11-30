import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthCookies } from './auth-cookies.js';
import { AuthService, type Session } from './auth.service.js';

const IS_PUBLIC = 'isPublic';

/** Opens an endpoint to anonymous requests. Everything else requires a session. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Sessions of authenticated requests; a WeakMap keeps the Express types untouched. */
const sessions = new WeakMap<Request, Session>();

/** For guards that run after `SessionGuard`. */
export function sessionOf(context: ExecutionContext): Session {
  const session = sessions.get(context.switchToHttp().getRequest<Request>());
  if (!session) {
    throw new UnauthorizedException();
  }
  return session;
}

export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext) =>
  sessionOf(context),
);

/** Registered globally, so a new endpoint is closed unless it is explicitly public. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cookies: AuthCookies,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets)) {
      return true;
    }
    const req = context.switchToHttp().getRequest<Request>();
    const token = this.cookies.read(req, 'session');
    const session = token ? await this.auth.authenticate(token) : null;
    if (!session) {
      throw new UnauthorizedException();
    }
    sessions.set(req, session);
    return true;
  }
}
