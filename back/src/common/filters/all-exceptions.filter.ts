import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AppException, ERROR_CODES, ErrorBody, ErrorCode } from '../errors/app.exception';

const STATUS_TO_CODE: Partial<Record<number, ErrorCode>> = {
  400: 'INVALID_INPUT',
  401: 'AUTH_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'INVALID_FILE',
  415: 'INVALID_FILE',
  429: 'RATE_LIMITED',
};

/**
 * Format d'erreur unique pour toute l'API :
 * { statusCode, error, message, details?, path, timestamp }
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    let body: ErrorBody;
    if (exception instanceof AppException) {
      body = exception.getResponse() as ErrorBody;
    } else if (exception instanceof ThrottlerException) {
      body = { statusCode: 429, error: 'RATE_LIMITED', message: ERROR_CODES.RATE_LIMITED.message };
    } else if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'INVALID_INPUT');
      const raw = exception.getResponse();
      const rawMessage = typeof raw === 'object' && raw && 'message' in raw ? (raw as { message: unknown }).message : undefined;
      body = {
        statusCode: status,
        error: code,
        message: typeof rawMessage === 'string' ? rawMessage : ERROR_CODES[code].message,
      };
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
      body = { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, error: 'INTERNAL_ERROR', message: ERROR_CODES.INTERNAL_ERROR.message };
    }

    res.status(body.statusCode).json({ ...body, path: req.url, timestamp: new Date().toISOString() });
  }
}
