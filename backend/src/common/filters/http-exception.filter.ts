import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { AppLogger } from '../logger/app-logger.service';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { error: 'Internal server error' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        body = { error: res };
      } else if (res && typeof res === 'object') {
        const obj = res as Record<string, unknown>;
        if (typeof obj.error === 'string' && !obj.message) {
          body = { ...obj };
        } else if (Array.isArray(obj.message)) {
          body = { ...obj, error: obj.message.join(', ') };
        } else if (typeof obj.message === 'string') {
          body = { ...obj, error: obj.message };
        } else {
          body = { ...obj };
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error('HTTP', 'Unhandled server exception', exception);
      const isProd = process.env.NODE_ENV === 'production';
      body = { error: isProd ? 'Internal server error' : (exception.message || 'Internal server error') };
    } else {
      this.logger.error('HTTP', 'Unhandled non-error exception', exception);
    }

    response.status(status).json(body);
  }
}
