import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { destination, type DestinationStream } from 'pino';
import type { Options } from 'pino-http';

/** Injection token of the stream logs are written to. Tests replace it to inspect the output. */
export const LOG_DESTINATION = Symbol('LOG_DESTINATION');

const httpOptions: Options = {
  // Allow-list instead of redaction alone: headers (cookies, tokens) and the query string
  // (the OAuth callback has `code` and `state` there) never reach the log.
  serializers: {
    req: (req: { id: unknown; method: string; url: string }) => ({
      id: req.id,
      method: req.method,
      path: req.url.split('?', 1)[0],
    }),
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
  },
  redact: ['*.authorization', '*.cookie', '*.token', '*.secret', '*.password'],
};

@Module({
  providers: [{ provide: LOG_DESTINATION, useFactory: () => destination(1) }],
  exports: [LOG_DESTINATION],
})
class LogDestinationModule {}

@Module({
  imports: [
    LoggerModule.forRootAsync({
      imports: [LogDestinationModule],
      inject: [LOG_DESTINATION],
      useFactory: (stream: DestinationStream) => ({ pinoHttp: [httpOptions, stream] }),
    }),
  ],
})
export class LoggingModule {}
