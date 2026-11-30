import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { GitHubWebhook } from './github-webhook.guard.js';
import { InvalidWebhookError, parseWebhook, type WebhookEvent } from './webhook-event.js';
import { WebhooksService } from './webhooks.service.js';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @GitHubWebhook()
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('github')
  async receive(
    // Not @Body: the global validation pipe expects an object, not bytes.
    @Req() req: Request<unknown, unknown, Buffer>,
    @Headers('x-github-delivery') deliveryId?: string,
    @Headers('x-github-event') event?: string,
  ): Promise<void> {
    if (!isUUID(deliveryId)) {
      throw new BadRequestException('Invalid delivery id');
    }
    await this.webhooks.receive(String(deliveryId), this.parse(event, req.body));
  }

  private parse(event: string | undefined, body: Buffer): WebhookEvent {
    try {
      return parseWebhook(event, body);
    } catch (error) {
      if (error instanceof InvalidWebhookError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
