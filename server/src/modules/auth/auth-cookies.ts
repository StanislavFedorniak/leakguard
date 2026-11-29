import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';
import { LOGIN_TTL_SECONDS, SESSION_TTL_SECONDS } from './auth.constants.js';

type CookieName = 'session' | 'login';

const TTL_SECONDS: Record<CookieName, number> = {
  session: SESSION_TTL_SECONDS,
  login: LOGIN_TTL_SECONDS,
};

/** Names and attributes of the auth cookies in one place. */
@Injectable()
export class AuthCookies {
  private readonly secure: boolean;
  private readonly options: CookieOptions;

  constructor(config: ConfigService<ApiEnvironmentVariables, true>) {
    this.secure = config.get('APP_URL', { infer: true }).startsWith('https://');
    this.options = {
      httpOnly: true,
      secure: this.secure,
      // Lax, not Strict: the callback is a top-level navigation from github.com.
      sameSite: 'lax',
      path: '/',
    };
  }

  read(req: Request, name: CookieName): string | undefined {
    const cookies: Record<string, unknown> = req.cookies ?? {};
    const value = cookies[this.fullName(name)];
    return typeof value === 'string' ? value : undefined;
  }

  set(res: Response, name: CookieName, value: string): void {
    res.cookie(this.fullName(name), value, {
      ...this.options,
      maxAge: TTL_SECONDS[name] * 1000,
    });
  }

  clear(res: Response, name: CookieName): void {
    res.clearCookie(this.fullName(name), this.options);
  }

  /** `__Host-` makes the browser reject a cookie planted by a subdomain; it requires https. */
  private fullName(name: CookieName): string {
    return `${this.secure ? '__Host-' : ''}leakguard_${name}`;
  }
}
