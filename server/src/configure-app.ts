import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { raw } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import type { ApiEnvironmentVariables } from './config/env.validation.js';

const WEBHOOK_PATH = '/api/v1/webhooks/github';

/** HTTP setup shared by the real server and the e2e tests. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<ApiEnvironmentVariables, true>>(ConfigService);

  app.useLogger(app.get(Logger));
  app.set('trust proxy', config.get('TRUSTED_PROXY_HOPS', { infer: true }));
  app.use(helmet());
  // The signature covers the exact bytes, so this body is not parsed. Registered before the parsers
  // of Nest, which leave a body that is already read alone. The list of repositories makes some
  // webhooks larger than the default limit; they are never compressed.
  app.use(WEBHOOK_PATH, raw({ type: 'application/json', limit: '5mb', inflate: false }));
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
}
