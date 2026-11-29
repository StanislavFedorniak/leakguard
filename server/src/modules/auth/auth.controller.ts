import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { CurrentUser, LoginError } from '@leakguard/shared';
import type { Request, Response } from 'express';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';
import { GitHubAccessError } from '../github/github-user-client.js';
import { GitHubOAuthError } from '../github/github-oauth-client.js';
import { UsersService } from '../users/users.service.js';
import { AuthCookies } from './auth-cookies.js';
import { AuthService, LoginFailedError, type Session } from './auth.service.js';
import { CurrentSession, Public } from './session.guard.js';

/** A repeated query parameter arrives as an array; only plain strings are accepted. */
function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);
  private readonly appUrl: string;

  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly cookies: AuthCookies,
    config: ConfigService<ApiEnvironmentVariables, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true });
  }

  /** Sends the browser to GitHub. */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Header('Cache-Control', 'no-store')
  @Get('github')
  async login(@Res() res: Response): Promise<void> {
    try {
      const { state, redirectUrl } = await this.auth.startLogin();
      this.cookies.set(res, 'login', state);
      res.redirect(redirectUrl);
    } catch (error) {
      this.redirectWithError(res, error);
    }
  }

  /** GitHub sends the browser back here. Always answers with a redirect to the client. */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Header('Cache-Control', 'no-store')
  @Get('github/callback')
  async callback(
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const cookieState = this.cookies.read(req, 'login');
    this.cookies.clear(res, 'login');
    try {
      const token = await this.auth.finishLogin({
        code: asString(query.code),
        state: asString(query.state),
        error: asString(query.error),
        cookieState,
        previousToken: this.cookies.read(req, 'session'),
      });
      this.cookies.set(res, 'session', token);
      res.redirect(`${this.appUrl}/repositories`);
    } catch (error) {
      this.redirectWithError(res, error);
    }
  }

  @Header('Cache-Control', 'no-store')
  @Get('me')
  async me(@CurrentSession() session: Session): Promise<CurrentUser> {
    const user = await this.users.findById(session.userId);
    if (!user) {
      throw new UnauthorizedException();
    }
    return { id: user.id, login: user.login, avatarUrl: user.avatarUrl };
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(
    @CurrentSession() session: Session,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(session);
    this.cookies.clear(res, 'session');
  }

  private redirectWithError(res: Response, error: unknown): void {
    let reason: LoginError = 'unavailable';
    if (error instanceof LoginFailedError) {
      reason = error.reason;
    } else if (error instanceof GitHubOAuthError || error instanceof GitHubAccessError) {
      reason = 'github_error';
    }
    // Only the kind of the error: messages of unexpected errors may contain values.
    this.logger.warn(
      `Sign-in failed: ${error instanceof Error ? error.name : 'unknown'}, ${reason}`,
    );
    res.redirect(`${this.appUrl}/login?error=${reason}`);
  }
}
