import {
  applyDecorators,
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';
import { SkipOriginCheck } from '../auth/origin.guard.js';
import { Public } from '../auth/session.guard.js';
import { isSignatureValid } from './webhook-signature.js';

@Injectable()
export class GitHubWebhookGuard implements CanActivate {
  private readonly secret: string;

  constructor(config: ConfigService<ApiEnvironmentVariables, true>) {
    this.secret = config.get('GITHUB_WEBHOOK_SECRET', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const body: unknown = req.body;
    // Anything but a Buffer was not read by the raw parser, so its exact bytes are unknown.
    if (
      !Buffer.isBuffer(body) ||
      !isSignatureValid(body, req.get('x-hub-signature-256'), this.secret)
    ) {
      throw new UnauthorizedException('Invalid signature');
    }
    return true;
  }
}

/**
 * Opens an endpoint to GitHub. One decorator, so that the session and the origin checks
 * cannot be switched off without the signature check.
 */
export const GitHubWebhook = () =>
  applyDecorators(Public(), SkipOriginCheck(), UseGuards(GitHubWebhookGuard));
