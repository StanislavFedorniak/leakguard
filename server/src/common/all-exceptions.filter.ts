import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

/** The only shape of an error response. */
export interface ErrorBody {
  statusCode: number;
  message: string;
  /** Validation errors, one per problem. */
  details?: string[];
}

function toBody(exception: HttpException): ErrorBody {
  const statusCode = exception.getStatus();
  const response = exception.getResponse();
  const raw = typeof response === 'object' && 'message' in response ? response.message : response;
  return Array.isArray(raw)
    ? { statusCode, message: 'Validation failed', details: raw.map(String) }
    : { statusCode, message: typeof raw === 'string' ? raw : exception.message };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) {
      return;
    }
    if (exception instanceof HttpException) {
      res.status(exception.getStatus()).json(toBody(exception));
      return;
    }
    // Only the stack: database errors carry query parameters in their properties.
    this.logger.error(exception instanceof Error ? exception.stack : 'Unknown error');
    const body: ErrorBody = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    };
    res.status(body.statusCode).json(body);
  }
}
